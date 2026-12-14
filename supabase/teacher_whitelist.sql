-- Alula 商業化／防白撞老師白名單資料表（可選，為將來訂閱／被動收入預留）
-- 使用方式：於 Supabase SQL Editor 執行一次，以後只需喺 Table Editor 加減老師 email 即刻生效（免重新部署）

create table if not exists public.teacher_whitelist (
  email text primary key,
  display_name text,
  plan text not null default 'pro',
  active boolean not null default true,
  expires_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

alter table public.teacher_whitelist enable row level security;

-- 容許已登入使用者查詢自己電郵是否在白名單內（不暴露其他老師名單）
drop policy if exists "read own whitelist entry" on public.teacher_whitelist;
create policy "read own whitelist entry"
  on public.teacher_whitelist
  for select
  to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

-- 範例：加入你自己做首位白名單老師（請改為你自己的真實電郵）
-- insert into public.teacher_whitelist (email, display_name, plan, active)
-- values ('papasdith@gmail.com', 'Miss Lam', 'founder', true)
-- on conflict (email) do update set active = true;
