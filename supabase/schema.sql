-- 나를 위한 3시간: 기록 표. Supabase 대시보드 → SQL Editor에 붙여 넣고 한 번 실행한다.
create table public.entries (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,
  date       date        not null,
  minutes    integer     not null check (minutes > 0),
  tag_id     text,
  primary key (user_id, id)
);

-- 로그인한 본인의 기록만 읽고 쓸 수 있다
alter table public.entries enable row level security;
create policy "own entries" on public.entries
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.entries from anon;
grant select, insert, update, delete on public.entries to authenticated;
