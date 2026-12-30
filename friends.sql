-- Run once in Supabase → SQL Editor, AFTER setup.sql.
create table public.posts (
  id bigint generated always as identity primary key,
  author uuid not null default auth.uid() references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create table public.messages (
  id bigint generated always as identity primary key,
  sender uuid not null default auth.uid() references public.profiles on delete cascade,
  recipient uuid not null references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
alter table public.posts enable row level security;
alter table public.messages enable row level security;
create policy "members read posts" on public.posts for select to authenticated using (true);
create policy "post as me" on public.posts for insert to authenticated with check ((select auth.uid()) = author);
create policy "read my chats" on public.messages for select to authenticated using ((select auth.uid()) in (sender, recipient));
create policy "send as me" on public.messages for insert to authenticated with check ((select auth.uid()) = sender);
revoke all on public.posts, public.messages from anon, authenticated;
grant select, insert (body) on public.posts to authenticated;
grant select, insert (recipient, body) on public.messages to authenticated;
