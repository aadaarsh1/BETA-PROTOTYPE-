-- Run once in Supabase → SQL Editor.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) <= 50),
  bio text not null default '' check (char_length(bio) <= 300)
);
create table public.user_state (
  id uuid primary key references auth.users on delete cascade,
  data jsonb not null default '{}' check (pg_column_size(data) < 500000)
);
alter table public.profiles enable row level security;
alter table public.user_state enable row level security;

create policy "anyone reads profiles" on public.profiles for select using (true);
create policy "edit own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "own data only" on public.user_state for all to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

revoke all on public.profiles, public.user_state from anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant update (display_name, bio) on public.profiles to authenticated;
grant select, insert, update on public.user_state to authenticated;

create function public.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username, display_name, bio) values (
    new.id,
    new.raw_user_meta_data->>'username',
    left(coalesce(new.raw_user_meta_data->>'display_name', 'New member'), 50),
    left(coalesce(new.raw_user_meta_data->>'bio', ''), 300));
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.new_user();

-- Lets a signed-in person delete only their own account.
create function public.delete_me() returns void language sql security definer set search_path = '' as
$$ delete from auth.users where id = auth.uid() $$;

revoke execute on function public.new_user(), public.delete_me() from public, anon, authenticated;
grant execute on function public.delete_me() to authenticated;
