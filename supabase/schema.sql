-- ============================================================================
-- 中文科互動工作紙與實時課堂批改系統 — Supabase PostgreSQL Schema
-- 涵蓋：5 層資料表、約束與索引、自動時間戳與 lesson_id 同步觸發器、
--       Storage Buckets、Realtime 訂閱設定、RLS 權限與學生無名單入座 RPC
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. 共用觸發器函式
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. 核心資料表（對應 5 層領域結構）
-- ----------------------------------------------------------------------------

-- 第 1 層：功課／課堂（含唯一 Classwork Code）
CREATE TABLE IF NOT EXISTS public.lessons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  work_code TEXT NOT NULL,
  title TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'live' CHECK (mode IN ('live', 'batch')),
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  -- 全份功課共用之老師自訂常用評語／分數貼紙／書籤 Tag 與 AI 評分準則庫
  custom_comments JSONB NOT NULL DEFAULT '[]'::jsonb,
  custom_score_stamps JSONB NOT NULL DEFAULT '[]'::jsonb,
  custom_bookmark_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  scheme_bank JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT lessons_work_code_unique UNIQUE (work_code),
  CONSTRAINT lessons_work_code_nonempty CHECK (btrim(work_code) <> '')
);

CREATE INDEX IF NOT EXISTS idx_lessons_teacher_list
  ON public.lessons (teacher_id, archived, updated_at DESC);

CREATE TRIGGER trg_lessons_updated_at
  BEFORE UPDATE ON public.lessons
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 第 2 層：功課內的多份文件（如「閱讀材料」、「答題紙」）
CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id UUID NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documents_lesson_order
  ON public.documents (lesson_id, sort_order);

-- 第 3 層：單一頁面（含底圖尺寸與母版解題層 JSONB）
CREATE TABLE IF NOT EXISTS public.pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  -- 冗餘 lesson_id（由觸發器自動補全），支援 Supabase Realtime 按 lesson_id 精準過濾母版廣播
  lesson_id UUID NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  base_image_url TEXT NOT NULL,
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  master_strokes JSONB NOT NULL DEFAULT '[]'::jsonb,
  master_texts JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pages_document_order
  ON public.pages (document_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_pages_lesson_id
  ON public.pages (lesson_id);

CREATE OR REPLACE FUNCTION public.fill_page_lesson_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.lesson_id IS NULL THEN
    SELECT d.lesson_id INTO NEW.lesson_id
    FROM public.documents d
    WHERE d.id = NEW.document_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_01_pages_fill_lesson_id
  BEFORE INSERT ON public.pages
  FOR EACH ROW EXECUTE FUNCTION public.fill_page_lesson_id();

CREATE TRIGGER trg_02_pages_updated_at
  BEFORE UPDATE ON public.pages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 第 4 層（其一）：框選答題區（歸一化座標 0..1、滿分與選填評分準則 Marking Scheme）
CREATE TABLE IF NOT EXISTS public.answer_zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  max_score NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (max_score >= 0),
  x DOUBLE PRECISION NOT NULL CHECK (x >= 0 AND x <= 1),
  y DOUBLE PRECISION NOT NULL CHECK (y >= 0 AND y <= 1),
  w DOUBLE PRECISION NOT NULL CHECK (w > 0 AND w <= 1),
  h DOUBLE PRECISION NOT NULL CHECK (h > 0 AND h <= 1),
  sort_order INTEGER NOT NULL DEFAULT 0,
  -- 選填評分準則：{ "text": "...", "referenceImageUrl": "..." }
  marking_scheme JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_answer_zones_page_order
  ON public.answer_zones (page_id, sort_order);

-- 第 4 層（其二）：學生作答主紀錄（同一功課內 student_key 唯一）
CREATE TABLE IF NOT EXISTS public.student_docs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id UUID NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  student_key TEXT NOT NULL,
  student_no TEXT,
  display_name TEXT NOT NULL,
  need_help BOOLEAN NOT NULL DEFAULT FALSE,
  manual_total_score NUMERIC(7, 2),
  -- 綁定學生當前匿名 Auth Session（換機輸入相同 Code+姓名時由 RPC 更新綁定）
  auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT student_docs_lesson_key_unique UNIQUE (lesson_id, student_key)
);

CREATE INDEX IF NOT EXISTS idx_student_docs_lesson_updated
  ON public.student_docs (lesson_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_docs_auth_user
  ON public.student_docs (auth_user_id);

CREATE TRIGGER trg_student_docs_updated_at
  BEFORE UPDATE ON public.student_docs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 第 5 層（其一）：學生單頁作答、老師批改與貼紙資料
CREATE TABLE IF NOT EXISTS public.student_page_data (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id UUID NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  student_doc_id UUID NOT NULL REFERENCES public.student_docs(id) ON DELETE CASCADE,
  page_id UUID NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  student_strokes JSONB NOT NULL DEFAULT '[]'::jsonb,
  student_texts JSONB NOT NULL DEFAULT '[]'::jsonb,
  feedback_strokes JSONB NOT NULL DEFAULT '[]'::jsonb,
  feedback_texts JSONB NOT NULL DEFAULT '[]'::jsonb,
  stickers JSONB NOT NULL DEFAULT '[]'::jsonb,
  page_thumb_url TEXT,
  -- 預留欄位（Phase 6B 模式 B）：匯入學生紙本 Scan 卷獨立底圖與整頁位移微調
  custom_base_image_url TEXT,
  page_offset_x DOUBLE PRECISION NOT NULL DEFAULT 0,
  page_offset_y DOUBLE PRECISION NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT student_page_data_unique UNIQUE (student_doc_id, page_id)
);

CREATE INDEX IF NOT EXISTS idx_student_page_data_lesson_page
  ON public.student_page_data (lesson_id, page_id);

CREATE INDEX IF NOT EXISTS idx_student_page_data_student
  ON public.student_page_data (student_doc_id);

CREATE OR REPLACE FUNCTION public.fill_student_child_lesson_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.lesson_id IS NULL THEN
    SELECT s.lesson_id INTO NEW.lesson_id
    FROM public.student_docs s
    WHERE s.id = NEW.student_doc_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_01_student_page_data_fill_lesson_id
  BEFORE INSERT ON public.student_page_data
  FOR EACH ROW EXECUTE FUNCTION public.fill_student_child_lesson_id();

CREATE TRIGGER trg_03_student_page_data_updated_at
  BEFORE UPDATE ON public.student_page_data
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 第 5 層（其二）：學生單題數字分數與本機裁切 WebP 細縮圖
CREATE TABLE IF NOT EXISTS public.student_zone_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id UUID NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  student_doc_id UUID NOT NULL REFERENCES public.student_docs(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES public.answer_zones(id) ON DELETE CASCADE,
  numeric_score NUMERIC(6, 2),
  zone_thumb_url TEXT,
  -- 預留欄位（Phase 7）：支援外部預改草稿（'draft'）與正式確認（'confirmed'）
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('draft', 'confirmed')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT student_zone_scores_unique UNIQUE (student_doc_id, zone_id)
);

CREATE INDEX IF NOT EXISTS idx_student_zone_scores_lesson_zone
  ON public.student_zone_scores (lesson_id, zone_id);

CREATE INDEX IF NOT EXISTS idx_student_zone_scores_student
  ON public.student_zone_scores (student_doc_id);

CREATE TRIGGER trg_01_student_zone_scores_fill_lesson_id
  BEFORE INSERT ON public.student_zone_scores
  FOR EACH ROW EXECUTE FUNCTION public.fill_student_child_lesson_id();

CREATE TRIGGER trg_03_student_zone_scores_updated_at
  BEFORE UPDATE ON public.student_zone_scores
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. 學生安全入座 RPC（§3.7：只憑 Code + 姓名／學號進入或接續作答，絕不暴露全班名單）
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.join_lesson_by_code(
  p_work_code TEXT,
  p_student_key TEXT,
  p_display_name TEXT,
  p_student_no TEXT DEFAULT NULL
)
RETURNS TABLE (
  lesson_id UUID,
  lesson_title TEXT,
  work_code TEXT,
  student_doc_id UUID,
  student_key TEXT,
  display_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_lesson public.lessons%ROWTYPE;
  v_student public.student_docs%ROWTYPE;
  v_clean_code TEXT := upper(regexp_replace(btrim(p_work_code), '\s+', '-', 'g'));
  v_clean_key TEXT := lower(regexp_replace(btrim(p_student_key), '\s+', ' ', 'g'));
  v_clean_name TEXT := regexp_replace(btrim(p_display_name), '\s+', ' ', 'g');
  v_clean_no TEXT := NULLIF(btrim(COALESCE(p_student_no, '')), '');
BEGIN
  IF v_clean_code = '' OR v_clean_key = '' OR v_clean_name = '' THEN
    RAISE EXCEPTION '請輸入有效的功課 Code 與姓名／學號';
  END IF;

  SELECT * INTO v_lesson
  FROM public.lessons l
  WHERE l.work_code = v_clean_code
    AND l.archived = FALSE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION '找不到對應的功課 Code：%', v_clean_code;
  END IF;

  INSERT INTO public.student_docs (
    lesson_id,
    student_key,
    student_no,
    display_name,
    auth_user_id
  )
  VALUES (
    v_lesson.id,
    v_clean_key,
    v_clean_no,
    v_clean_name,
    auth.uid()
  )
  ON CONFLICT ON CONSTRAINT student_docs_lesson_key_unique DO UPDATE
    SET display_name = EXCLUDED.display_name,
        student_no = COALESCE(EXCLUDED.student_no, public.student_docs.student_no),
        auth_user_id = COALESCE(auth.uid(), public.student_docs.auth_user_id),
        updated_at = NOW()
  RETURNING * INTO v_student;

  RETURN QUERY
  SELECT
    v_lesson.id,
    v_lesson.title,
    v_lesson.work_code,
    v_student.id,
    v_student.student_key,
    v_student.display_name;
END;
$$;

GRANT EXECUTE ON FUNCTION public.join_lesson_by_code(TEXT, TEXT, TEXT, TEXT)
  TO anon, authenticated;

-- 學生入座前預覽功課標題與頁數（只回傳公開基本資訊，不暴露任何學生資料）
CREATE OR REPLACE FUNCTION public.get_lesson_public_info(p_work_code TEXT)
RETURNS TABLE (
  lesson_id UUID,
  lesson_title TEXT,
  work_code TEXT,
  document_count INTEGER,
  page_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_code TEXT := upper(regexp_replace(btrim(p_work_code), '\s+', '-', 'g'));
BEGIN
  RETURN QUERY
  SELECT
    l.id,
    l.title,
    l.work_code,
    (SELECT COUNT(*)::INTEGER FROM public.documents d WHERE d.lesson_id = l.id),
    (SELECT COUNT(*)::INTEGER FROM public.pages p WHERE p.lesson_id = l.id)
  FROM public.lessons l
  WHERE l.work_code = v_clean_code
    AND l.archived = FALSE
  LIMIT 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_lesson_public_info(TEXT)
  TO anon, authenticated;

-- 學生透過個人連結（/l/:workCode/:studentKey）重開或換機續寫時，安全驗證並綁定當前匿名 Session
CREATE OR REPLACE FUNCTION public.resume_student_by_key(
  p_work_code TEXT,
  p_student_key TEXT
)
RETURNS TABLE (
  lesson_id UUID,
  student_doc_id UUID,
  student_key TEXT,
  student_no TEXT,
  display_name TEXT,
  need_help BOOLEAN,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_code TEXT := upper(regexp_replace(btrim(p_work_code), '\s+', '-', 'g'));
  v_clean_key TEXT := lower(regexp_replace(btrim(p_student_key), '\s+', ' ', 'g'));
  v_lesson_id UUID;
  v_student public.student_docs%ROWTYPE;
BEGIN
  SELECT l.id INTO v_lesson_id
  FROM public.lessons l
  WHERE l.work_code = v_clean_code
    AND l.archived = FALSE
  LIMIT 1;

  IF v_lesson_id IS NULL THEN
    RETURN;
  END IF;

  SELECT * INTO v_student
  FROM public.student_docs s
  WHERE s.lesson_id = v_lesson_id
    AND lower(s.student_key) = v_clean_key
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF auth.uid() IS NOT NULL AND v_student.auth_user_id IS DISTINCT FROM auth.uid() THEN
    UPDATE public.student_docs
    SET auth_user_id = auth.uid(),
        updated_at = NOW()
    WHERE id = v_student.id
    RETURNING * INTO v_student;
  END IF;

  RETURN QUERY
  SELECT
    v_lesson_id,
    v_student.id,
    v_student.student_key,
    v_student.student_no,
    v_student.display_name,
    v_student.need_help,
    v_student.updated_at;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resume_student_by_key(TEXT, TEXT)
  TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (RLS) 權限隔離
-- ----------------------------------------------------------------------------

ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.answer_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_docs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_page_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_zone_scores ENABLE ROW LEVEL SECURITY;

-- 確保 authenticated / anon 角色具備資料表層級存取權（實際行級權限由下方 RLS 嚴格把關）
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- 輔助判斷函式：檢查目前登入者是否為該 lesson 的所屬老師
CREATE OR REPLACE FUNCTION public.is_lesson_teacher(p_lesson_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.lessons l
    WHERE l.id = p_lesson_id AND l.teacher_id = auth.uid()
  );
$$;

-- 輔助判斷函式：檢查目前登入者是否已透過該 lesson 入座為學生
CREATE OR REPLACE FUNCTION public.is_lesson_student(p_lesson_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.student_docs s
    WHERE s.lesson_id = p_lesson_id AND s.auth_user_id = auth.uid()
  );
$$;

-- lessons：老師完全控制；已入座學生僅可讀取該功課基本資訊
CREATE POLICY "lessons_teacher_all" ON public.lessons
  FOR ALL TO authenticated
  USING (teacher_id = auth.uid())
  WITH CHECK (teacher_id = auth.uid());

CREATE POLICY "lessons_student_select" ON public.lessons
  FOR SELECT TO authenticated
  USING (public.is_lesson_student(id));

-- documents：老師完全控制；已入座學生唯讀
CREATE POLICY "documents_teacher_all" ON public.documents
  FOR ALL TO authenticated
  USING (public.is_lesson_teacher(lesson_id))
  WITH CHECK (public.is_lesson_teacher(lesson_id));

CREATE POLICY "documents_student_select" ON public.documents
  FOR SELECT TO authenticated
  USING (public.is_lesson_student(lesson_id));

-- pages：老師完全控制（含母版解題層）；已入座學生唯讀
CREATE POLICY "pages_teacher_all" ON public.pages
  FOR ALL TO authenticated
  USING (public.is_lesson_teacher(lesson_id))
  WITH CHECK (public.is_lesson_teacher(lesson_id));

CREATE POLICY "pages_student_select" ON public.pages
  FOR SELECT TO authenticated
  USING (public.is_lesson_student(lesson_id));

-- answer_zones：老師完全控制；已入座學生唯讀（供本機裁切 AnswerZone 縮圖）
CREATE POLICY "answer_zones_teacher_all" ON public.answer_zones
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pages p
      WHERE p.id = answer_zones.page_id
        AND public.is_lesson_teacher(p.lesson_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.pages p
      WHERE p.id = answer_zones.page_id
        AND public.is_lesson_teacher(p.lesson_id)
    )
  );

CREATE POLICY "answer_zones_student_select" ON public.answer_zones
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pages p
      WHERE p.id = answer_zones.page_id
        AND public.is_lesson_student(p.lesson_id)
    )
  );

-- student_docs：老師完全控制；學生只可見與更新自己的紀錄（例如切換舉手狀態 need_help）
CREATE POLICY "student_docs_teacher_all" ON public.student_docs
  FOR ALL TO authenticated
  USING (public.is_lesson_teacher(lesson_id))
  WITH CHECK (public.is_lesson_teacher(lesson_id));

CREATE POLICY "student_docs_self_select" ON public.student_docs
  FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid());

CREATE POLICY "student_docs_self_update" ON public.student_docs
  FOR UPDATE TO authenticated
  USING (auth_user_id = auth.uid())
  WITH CHECK (auth_user_id = auth.uid());

-- student_page_data：老師完全控制；學生僅可存取自己 student_doc 的頁面資料
CREATE POLICY "student_page_data_teacher_all" ON public.student_page_data
  FOR ALL TO authenticated
  USING (public.is_lesson_teacher(lesson_id))
  WITH CHECK (public.is_lesson_teacher(lesson_id));

CREATE POLICY "student_page_data_self_all" ON public.student_page_data
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.student_docs s
      WHERE s.id = student_page_data.student_doc_id
        AND s.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.student_docs s
      WHERE s.id = student_page_data.student_doc_id
        AND s.auth_user_id = auth.uid()
    )
  );

-- student_zone_scores：老師完全控制；學生僅可讀取自己的分數並寫入 zone_thumb_url
CREATE POLICY "student_zone_scores_teacher_all" ON public.student_zone_scores
  FOR ALL TO authenticated
  USING (public.is_lesson_teacher(lesson_id))
  WITH CHECK (public.is_lesson_teacher(lesson_id));

CREATE POLICY "student_zone_scores_self_all" ON public.student_zone_scores
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.student_docs s
      WHERE s.id = student_zone_scores.student_doc_id
        AND s.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.student_docs s
      WHERE s.id = student_zone_scores.student_doc_id
        AND s.auth_user_id = auth.uid()
    )
  );

-- 防止學生透過前端竄改老師批改層（feedback_* / stickers）與數字分數（numeric_score / manual_total_score）
CREATE OR REPLACE FUNCTION public.guard_student_protected_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF public.is_lesson_teacher(NEW.lesson_id) THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'student_docs' THEN
    NEW.manual_total_score := OLD.manual_total_score;
  ELSIF TG_TABLE_NAME = 'student_page_data' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.feedback_strokes := '[]'::jsonb;
      NEW.feedback_texts := '[]'::jsonb;
      NEW.stickers := '[]'::jsonb;
      NEW.custom_base_image_url := NULL;
    ELSE
      NEW.feedback_strokes := OLD.feedback_strokes;
      NEW.feedback_texts := OLD.feedback_texts;
      NEW.stickers := OLD.stickers;
      NEW.custom_base_image_url := OLD.custom_base_image_url;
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

CREATE TRIGGER trg_02_guard_student_docs_cols
  BEFORE UPDATE ON public.student_docs
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_protected_columns();

CREATE TRIGGER trg_02_guard_student_page_data_cols
  BEFORE INSERT OR UPDATE ON public.student_page_data
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_protected_columns();

CREATE TRIGGER trg_02_guard_student_zone_scores_cols
  BEFORE INSERT OR UPDATE ON public.student_zone_scores
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_protected_columns();

-- ----------------------------------------------------------------------------
-- 5. Storage Buckets（底圖 lesson-pages + 預切縮圖 student-thumbs）
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'lesson-pages',
    'lesson-pages',
    TRUE,
    20971520, -- 20MB
    ARRAY['image/png', 'image/jpeg', 'image/webp']
  ),
  (
    'student-thumbs',
    'student-thumbs',
    TRUE,
    2097152, -- 2MB（細縮圖通常 < 80KB）
    ARRAY['image/webp', 'image/jpeg', 'image/png']
  )
ON CONFLICT (id) DO NOTHING;

-- Storage 存取策略（路徑慣例：{lessonId}/{...}）
CREATE POLICY "lesson_pages_public_read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'lesson-pages');

CREATE POLICY "lesson_pages_teacher_write" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'lesson-pages')
  WITH CHECK (bucket_id = 'lesson-pages');

CREATE POLICY "student_thumbs_public_read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'student-thumbs');

CREATE POLICY "student_thumbs_authenticated_write" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'student-thumbs')
  WITH CHECK (bucket_id = 'student-thumbs');

-- ----------------------------------------------------------------------------
-- 6. Realtime Publication（按 lesson_id 訂閱舉手狀態、縮圖更新與母版即時同步）
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  v_table TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'pages',
      'student_docs',
      'student_page_data',
      'student_zone_scores'
    ]
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END;
$$;
