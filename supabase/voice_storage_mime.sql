-- 開放 lesson-pages Storage bucket 接受老師語音氣泡評語音檔（m4a / mp4 / webm / ogg）
-- 請於 Supabase SQL Editor 貼上並執行一次（可重複安全執行）
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'audio/mp4',
  'audio/x-m4a',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg'
]
WHERE id = 'lesson-pages';
