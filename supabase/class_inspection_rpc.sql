-- ============================================================================
-- Alula 全班唯讀查簿安全鎖定 SQL（9¾ 月台「查簿權限」分頁專用）
-- 請於 Supabase SQL Editor 貼上並執行一次即可生效：
-- 1. 為 lessons 新增查簿開關（預設關閉）、密碼、自動過期日、允許下載 PDF 開關
-- 2. 提供伺服器端狀態查詢 RPC（get_class_inspection_status）
-- 3. 提供伺服器端密碼驗證＋資料讀取 RPC（get_class_inspection_bundle）
-- ============================================================================

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS inspect_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS inspect_passcode TEXT;

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS inspect_expires_at TIMESTAMPTZ;

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS inspect_allow_download BOOLEAN NOT NULL DEFAULT FALSE;

-- 1. 查詢查簿連結狀態（公開基本狀態，絕不回傳密碼或任何學生資料）
CREATE OR REPLACE FUNCTION public.get_class_inspection_status(
  p_work_code TEXT,
  p_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lesson public.lessons%ROWTYPE;
  v_expected_token TEXT;
BEGIN
  SELECT *
  INTO v_lesson
  FROM public.lessons
  WHERE upper(work_code) = upper(trim(p_work_code))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  v_expected_token := lower(substr(regexp_replace(v_lesson.id::text, '[^a-zA-Z0-9]', '', 'g'), 1, 8));
  IF v_expected_token <> lower(trim(p_token)) THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_lesson.archived OR NOT COALESCE(v_lesson.inspect_enabled, FALSE) THEN
    RETURN jsonb_build_object(
      'status', 'disabled',
      'lessonTitle', v_lesson.title,
      'workCode', v_lesson.work_code
    );
  END IF;

  IF v_lesson.inspect_expires_at IS NOT NULL AND v_lesson.inspect_expires_at <= NOW() THEN
    RETURN jsonb_build_object(
      'status', 'expired',
      'lessonTitle', v_lesson.title,
      'workCode', v_lesson.work_code,
      'expiresAt', v_lesson.inspect_expires_at
    );
  END IF;

  IF COALESCE(btrim(v_lesson.inspect_passcode), '') <> '' THEN
    RETURN jsonb_build_object(
      'status', 'requires_passcode',
      'lessonTitle', v_lesson.title,
      'workCode', v_lesson.work_code,
      'allowDownload', COALESCE(v_lesson.inspect_allow_download, FALSE),
      'expiresAt', v_lesson.inspect_expires_at
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'ok',
    'lessonTitle', v_lesson.title,
    'workCode', v_lesson.work_code,
    'allowDownload', COALESCE(v_lesson.inspect_allow_download, FALSE),
    'expiresAt', v_lesson.inspect_expires_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_class_inspection_status(TEXT, TEXT) TO anon, authenticated;

-- 2. 驗證開關／有效期／密碼後才回傳全班唯讀查簿資料（真正伺服器端驗證）
DROP FUNCTION IF EXISTS public.get_class_inspection_bundle(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.get_class_inspection_bundle(
  p_work_code TEXT,
  p_token TEXT,
  p_passcode TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lesson public.lessons%ROWTYPE;
  v_expected_token TEXT;
  v_docs JSONB;
  v_pages JSONB;
  v_zones JSONB;
  v_students JSONB;
  v_page_data JSONB;
  v_scores JSONB;
BEGIN
  SELECT *
  INTO v_lesson
  FROM public.lessons
  WHERE upper(work_code) = upper(trim(p_work_code))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'NOT_FOUND');
  END IF;

  v_expected_token := lower(substr(regexp_replace(v_lesson.id::text, '[^a-zA-Z0-9]', '', 'g'), 1, 8));
  IF v_expected_token <> lower(trim(p_token)) THEN
    RETURN jsonb_build_object('error', 'NOT_FOUND');
  END IF;

  IF v_lesson.archived OR NOT COALESCE(v_lesson.inspect_enabled, FALSE) THEN
    RETURN jsonb_build_object('error', 'DISABLED');
  END IF;

  IF v_lesson.inspect_expires_at IS NOT NULL AND v_lesson.inspect_expires_at <= NOW() THEN
    RETURN jsonb_build_object('error', 'EXPIRED');
  END IF;

  IF COALESCE(btrim(v_lesson.inspect_passcode), '') <> '' THEN
    IF lower(btrim(COALESCE(p_passcode, ''))) <> lower(btrim(v_lesson.inspect_passcode)) THEN
      RETURN jsonb_build_object('error', 'INVALID_PASSCODE');
    END IF;
  END IF;

  SELECT coalesce(jsonb_agg(d ORDER BY d.sort_order), '[]'::jsonb)
  INTO v_docs
  FROM public.documents d
  WHERE d.lesson_id = v_lesson.id;

  SELECT coalesce(jsonb_agg(p ORDER BY p.sort_order), '[]'::jsonb)
  INTO v_pages
  FROM public.pages p
  WHERE p.lesson_id = v_lesson.id;

  SELECT coalesce(jsonb_agg(z ORDER BY z.sort_order), '[]'::jsonb)
  INTO v_zones
  FROM public.answer_zones z
  WHERE z.page_id IN (SELECT id FROM public.pages WHERE lesson_id = v_lesson.id);

  SELECT coalesce(jsonb_agg(s ORDER BY s.student_key), '[]'::jsonb)
  INTO v_students
  FROM public.student_docs s
  WHERE s.lesson_id = v_lesson.id;

  SELECT coalesce(jsonb_agg(pd), '[]'::jsonb)
  INTO v_page_data
  FROM public.student_page_data pd
  WHERE pd.student_doc_id IN (SELECT id FROM public.student_docs WHERE lesson_id = v_lesson.id);

  SELECT coalesce(jsonb_agg(sr), '[]'::jsonb)
  INTO v_scores
  FROM public.student_zone_scores sr
  WHERE sr.student_doc_id IN (SELECT id FROM public.student_docs WHERE lesson_id = v_lesson.id);

  RETURN jsonb_build_object(
    'lesson', to_jsonb(v_lesson) - 'inspect_passcode',
    'documents', v_docs,
    'pages', v_pages,
    'zones', v_zones,
    'students', v_students,
    'studentPageData', v_page_data,
    'scoreRecords', v_scores,
    'allowDownload', COALESCE(v_lesson.inspect_allow_download, FALSE)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_class_inspection_bundle(TEXT, TEXT, TEXT) TO anon, authenticated;
