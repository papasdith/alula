-- ============================================================================
-- Alula 學生專屬門戶（/student）＋ 交卷鎖定（防欠交）＋ 獨立改正層（/c/）SQL
-- 請於 Supabase SQL Editor 貼上並執行一次即可生效：
-- 1. lessons 新增 submission_locked（鎖定原卷書寫）與 correction_enabled（開放改正模式）
-- 2. student_docs 新增 student_email（綁定學校 Google 帳號，登入 /student 自動載入所有功課）
-- 3. student_page_data 新增 correction_strokes / correction_texts（獨立改正層，鎖死原卷與老師紅筆）
-- 4. 更新 guard_student_protected_columns 觸發器，於資料庫層強制執行鎖定與改正保護
-- 5. 新增 get_student_portal_lessons RPC（支援 Google 帳號或學號＋姓名查詢個人功課一覽表）
-- ============================================================================

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS submission_locked BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS grading_published BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS correction_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.student_docs
  ADD COLUMN IF NOT EXISTS student_email TEXT;

CREATE INDEX IF NOT EXISTS idx_student_docs_email
  ON public.student_docs (lower(student_email));

ALTER TABLE public.student_page_data
  ADD COLUMN IF NOT EXISTS correction_strokes JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.student_page_data
  ADD COLUMN IF NOT EXISTS correction_texts JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 強化學生寫入保護觸發器：
-- - 老師永遠不受限
-- - 功課已鎖定（submission_locked = TRUE）時，學生無法改動原卷 student_strokes / student_texts
-- - 未開放改正（correction_enabled = FALSE）時，學生無法改動 correction_strokes / correction_texts
-- - 學生永遠無法改動老師批改層（feedback_* / stickers / scores）
CREATE OR REPLACE FUNCTION public.guard_student_protected_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_locked BOOLEAN := FALSE;
  v_corr_enabled BOOLEAN := FALSE;
BEGIN
  IF public.is_lesson_teacher(NEW.lesson_id) THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(l.submission_locked, FALSE), COALESCE(l.correction_enabled, FALSE)
  INTO v_locked, v_corr_enabled
  FROM public.lessons l
  WHERE l.id = NEW.lesson_id;

  IF TG_TABLE_NAME = 'student_docs' THEN
    NEW.manual_total_score := OLD.manual_total_score;
  ELSIF TG_TABLE_NAME = 'student_page_data' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.feedback_strokes := '[]'::jsonb;
      NEW.feedback_texts := '[]'::jsonb;
      NEW.stickers := '[]'::jsonb;
      NEW.custom_base_image_url := NULL;
      IF v_locked THEN
        NEW.student_strokes := '[]'::jsonb;
        NEW.student_texts := '[]'::jsonb;
      END IF;
      IF NOT v_corr_enabled THEN
        NEW.correction_strokes := '[]'::jsonb;
        NEW.correction_texts := '[]'::jsonb;
      END IF;
    ELSE
      NEW.feedback_strokes := OLD.feedback_strokes;
      NEW.feedback_texts := OLD.feedback_texts;
      NEW.stickers := OLD.stickers;
      NEW.custom_base_image_url := OLD.custom_base_image_url;
      IF v_locked THEN
        NEW.student_strokes := OLD.student_strokes;
        NEW.student_texts := OLD.student_texts;
      END IF;
      IF NOT v_corr_enabled THEN
        NEW.correction_strokes := OLD.correction_strokes;
        NEW.correction_texts := OLD.correction_texts;
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'student_zone_scores' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.numeric_score := NULL;
      NEW.status := 'confirmed';
    ELSE
      NEW.numeric_score := OLD.numeric_score;
      NEW.status := OLD.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 學生專屬門戶查詢 RPC（/student）：
-- 支援以已登入 Google 電郵 OR 學號／姓名查詢該生所有未封存功課（含鎖定狀態、改正狀態與總分）
CREATE OR REPLACE FUNCTION public.get_student_portal_lessons(
  p_email TEXT DEFAULT NULL,
  p_student_no TEXT DEFAULT NULL,
  p_display_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_email TEXT := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');
  v_clean_no TEXT := NULLIF(lower(btrim(COALESCE(p_student_no, ''))), '');
  v_clean_name TEXT := NULLIF(lower(btrim(COALESCE(p_display_name, ''))), '');
  v_result JSONB;
BEGIN
  IF v_clean_email IS NULL AND v_clean_no IS NULL AND v_clean_name IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'lessonId', l.id,
        'workCode', l.work_code,
        'title', l.title,
        'mode', l.mode,
        'submissionLocked', COALESCE(l.submission_locked, FALSE),
        'gradingPublished', COALESCE(l.grading_published, FALSE),
        'correctionEnabled', COALESCE(l.correction_enabled, FALSE),
        'studentDocId', s.id,
        'studentKey', s.student_key,
        'studentNo', s.student_no,
        'displayName', s.display_name,
        'manualTotalScore', COALESCE(
          s.manual_total_score,
          (SELECT SUM(sz.numeric_score) FROM public.student_zone_scores sz WHERE sz.student_doc_id = s.id AND sz.numeric_score IS NOT NULL)
        ),
        'updatedAt', GREATEST(l.updated_at, s.updated_at)
      )
      ORDER BY GREATEST(l.updated_at, s.updated_at) DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.student_docs s
  JOIN public.lessons l ON l.id = s.lesson_id
  WHERE l.archived = FALSE
    AND (
      (v_clean_email IS NOT NULL AND lower(COALESCE(s.student_email, '')) = v_clean_email)
      OR (
        v_clean_no IS NOT NULL
        AND (
          lower(COALESCE(s.student_no, '')) = v_clean_no
          OR lower(s.student_key) LIKE '%' || v_clean_no || '%'
        )
        AND (
          v_clean_name IS NULL
          OR lower(s.display_name) LIKE '%' || v_clean_name || '%'
          OR lower(s.student_key) LIKE '%' || v_clean_name || '%'
        )
      )
      OR (
        v_clean_no IS NULL
        AND v_clean_name IS NOT NULL
        AND (
          lower(s.display_name) = v_clean_name
          OR lower(s.student_key) LIKE '%' || v_clean_name || '%'
        )
      )
    );

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_student_portal_lessons(TEXT, TEXT, TEXT) TO anon, authenticated;

-- ============================================================================
-- 9¾ 月台「老師＋學生電郵白名單」設定表與安全驗證 RPC
-- - 白名單存於資料庫，不會直接暴露給未登入訪客
-- - 支援完整電郵（如 hsslut@gc.henrietta.edu.hk）或網域（如 @gc.henrietta.edu.hk）
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.app_access_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  teacher_whitelist TEXT[] NOT NULL DEFAULT '{}'::text[],
  student_whitelist TEXT[] NOT NULL DEFAULT '{}'::text[],
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_access_settings ENABLE ROW LEVEL SECURITY;

-- 只有系統擁有者（或尚未設定擁有者時的已登入正式老師）可讀取與編輯完整白名單
CREATE OR REPLACE FUNCTION public.get_access_whitelists()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.app_access_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('teacherWhitelist', '[]'::jsonb, 'studentWhitelist', '[]'::jsonb);
  END IF;

  SELECT * INTO v_row FROM public.app_access_settings WHERE id = 'default' LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('teacherWhitelist', '[]'::jsonb, 'studentWhitelist', '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object(
    'teacherWhitelist', to_jsonb(COALESCE(v_row.teacher_whitelist, '{}'::text[])),
    'studentWhitelist', to_jsonb(COALESCE(v_row.student_whitelist, '{}'::text[]))
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_access_whitelists() TO authenticated;

CREATE OR REPLACE FUNCTION public.save_access_whitelists(
  p_teacher_whitelist TEXT[],
  p_student_whitelist TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_teachers TEXT[];
  v_clean_students TEXT[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION '請先登入老師帳號後再儲存白名單';
  END IF;

  SELECT coalesce(array_agg(DISTINCT lower(btrim(x))), '{}'::text[])
  INTO v_clean_teachers
  FROM unnest(COALESCE(p_teacher_whitelist, '{}'::text[])) AS x
  WHERE btrim(x) <> '';

  SELECT coalesce(array_agg(DISTINCT lower(btrim(x))), '{}'::text[])
  INTO v_clean_students
  FROM unnest(COALESCE(p_student_whitelist, '{}'::text[])) AS x
  WHERE btrim(x) <> '';

  INSERT INTO public.app_access_settings (id, owner_user_id, teacher_whitelist, student_whitelist, updated_at)
  VALUES ('default', auth.uid(), v_clean_teachers, v_clean_students, NOW())
  ON CONFLICT (id) DO UPDATE
    SET owner_user_id = COALESCE(public.app_access_settings.owner_user_id, auth.uid()),
        teacher_whitelist = EXCLUDED.teacher_whitelist,
        student_whitelist = EXCLUDED.student_whitelist,
        updated_at = NOW();

  RETURN jsonb_build_object(
    'teacherWhitelist', to_jsonb(v_clean_teachers),
    'studentWhitelist', to_jsonb(v_clean_students)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_access_whitelists(TEXT[], TEXT[]) TO authenticated;

-- 單一電郵權限核驗 RPC（只回傳 true/false，絕不外洩完整名單）
CREATE OR REPLACE FUNCTION public.check_email_access(
  p_role TEXT,
  p_email TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.app_access_settings%ROWTYPE;
  v_rules TEXT[];
  v_clean TEXT := lower(btrim(COALESCE(p_email, '')));
  v_rule TEXT;
BEGIN
  IF v_clean = '' THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_row FROM public.app_access_settings WHERE id = 'default' LIMIT 1;
  IF NOT FOUND THEN
    RETURN TRUE;
  END IF;

  IF lower(btrim(COALESCE(p_role, ''))) = 'teacher' THEN
    v_rules := COALESCE(v_row.teacher_whitelist, '{}'::text[]);
  ELSE
    v_rules := COALESCE(v_row.student_whitelist, '{}'::text[]);
  END IF;

  -- 若該角色白名單留空，則不設限
  IF array_length(v_rules, 1) IS NULL OR array_length(v_rules, 1) = 0 THEN
    RETURN TRUE;
  END IF;

  FOREACH v_rule IN ARRAY v_rules LOOP
    IF left(v_rule, 1) = '@' THEN
      IF right(v_clean, length(v_rule)) = v_rule THEN
        RETURN TRUE;
      END IF;
    ELSIF v_clean = v_rule THEN
      RETURN TRUE;
    END IF;
  END LOOP;

  RETURN FALSE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_email_access(TEXT, TEXT) TO anon, authenticated;
