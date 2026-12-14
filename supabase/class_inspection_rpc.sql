-- Alula Phase 7：全班一條連結唯讀查簿專頁 RPC（供未登入之科主任／副主任免登入開啟 /inspect/:workCode/:token）
-- 請於 Supabase SQL Editor 貼上執行一次即可生效：

create or replace function public.get_class_inspection_bundle(
  p_work_code text,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lesson public.lessons%rowtype;
  v_expected_token text;
  v_docs jsonb;
  v_pages jsonb;
  v_zones jsonb;
  v_students jsonb;
  v_page_data jsonb;
  v_scores jsonb;
begin
  select *
  into v_lesson
  from public.lessons
  where upper(work_code) = upper(trim(p_work_code))
  limit 1;

  if not found then
    return null;
  end if;

  v_expected_token := lower(substr(regexp_replace(v_lesson.id::text, '[^a-zA-Z0-9]', '', 'g'), 1, 8));
  if v_expected_token <> lower(trim(p_token)) then
    return null;
  end if;

  select coalesce(jsonb_agg(d order by d.sort_order), '[]'::jsonb)
  into v_docs
  from public.lesson_documents d
  where d.lesson_id = v_lesson.id;

  select coalesce(jsonb_agg(p order by p.sort_order), '[]'::jsonb)
  into v_pages
  from public.pages p
  where p.lesson_id = v_lesson.id;

  select coalesce(jsonb_agg(z order by z.sort_order), '[]'::jsonb)
  into v_zones
  from public.answer_zones z
  where z.page_id in (select id from public.pages where lesson_id = v_lesson.id);

  select coalesce(jsonb_agg(s order by s.student_key), '[]'::jsonb)
  into v_students
  from public.student_docs s
  where s.lesson_id = v_lesson.id;

  select coalesce(jsonb_agg(pd), '[]'::jsonb)
  into v_page_data
  from public.student_page_data pd
  where pd.student_doc_id in (select id from public.student_docs where lesson_id = v_lesson.id);

  select coalesce(jsonb_agg(sr), '[]'::jsonb)
  into v_scores
  from public.score_records sr
  where sr.student_doc_id in (select id from public.student_docs where lesson_id = v_lesson.id);

  return jsonb_build_object(
    'lesson', to_jsonb(v_lesson),
    'documents', v_docs,
    'pages', v_pages,
    'zones', v_zones,
    'students', v_students,
    'studentPageData', v_page_data,
    'scoreRecords', v_scores
  );
end;
$$;

grant execute on function public.get_class_inspection_bundle(text, text) to anon, authenticated;
