begin;
-- Require a fresh project and prevent registrations during setup.
lock table auth.users in share row exclusive mode;
do $$
begin
 if exists (select 1 from auth.users) then
   raise exception 'Existing Auth users found. Review accounts before installing chat.';
 end if;
end $$;

create function public.uzzap_ready() returns boolean language sql stable
security invoker set search_path = '' as $$ select true $$;
grant execute on function public.uzzap_ready() to anon, authenticated;

create table public.profiles (
 id uuid primary key references auth.users on delete cascade,
 email text, display_name text, avatar_url text,
 created_at timestamptz not null default now()
);
create table public.messages (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users,
 parent_id uuid references public.messages(id),
 body text not null check (length(body) between 1 and 4000 and body ~ '[^[:space:]]'),
 created_at timestamptz not null default now()
);
create index on public.messages(created_at);
create index on public.messages(parent_id);
create table public.allowed_emails (
 email text primary key, invited_by uuid references auth.users on delete set null,
 created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.messages enable row level security;
alter table public.allowed_emails enable row level security;
revoke all on public.profiles, public.messages, public.allowed_emails from anon, authenticated, public;
grant select(id,display_name,avatar_url) on public.profiles to authenticated;
grant select, insert(user_id,parent_id,body) on public.messages to authenticated;
grant select, insert, update on public.allowed_emails to service_role;
create policy names on public.profiles for select to authenticated using (true);
create policy history on public.messages for select to authenticated using (true);
create policy post on public.messages for insert to authenticated
 with check (user_id = (select auth.uid()));

-- Install on a fresh project. Only Auth controls these two fields.
create function public.check_access() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
 -- Auth records invited_at after insertion, in the same transaction.
 if not exists (select 1 from auth.users where id=new.id and
   (invited_at is not null or raw_app_meta_data->>'provider'='google')) then
   raise exception 'An invitation or Google login is required';
 end if;
 return new;
end $$;
revoke execute on function public.check_access() from public,anon,authenticated;
create constraint trigger check_access after insert on auth.users
 deferrable initially deferred for each row execute function public.check_access();

create function public.sync_profile() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
 insert into public.profiles(id,email,display_name,avatar_url)
 values(new.id,new.email,left(coalesce(nullif(new.raw_user_meta_data->>'full_name',''),
 split_part(new.email,'@',1),'Member'),60),new.raw_user_meta_data->>'avatar_url')
 on conflict(id) do update set email=excluded.email,display_name=excluded.display_name,
 avatar_url=excluded.avatar_url;
 return new;
end $$;
revoke execute on function public.sync_profile() from public,anon,authenticated;
create trigger profile_sync after insert or update of email,raw_user_meta_data
 on auth.users for each row execute function public.sync_profile();
alter publication supabase_realtime add table public.messages;
commit;
