-- Courtside attendance foundation. Apply only after venue-desk is ACTIVE_HEALTHY.
begin;
create table public.cs_attendance_staff (
 user_id uuid primary key references auth.users(id),
 display_name text not null check (length(trim(display_name))>0),
 role text not null default 'staff' check(role in ('staff','admin')),
 active boolean not null default true
);
create table public.cs_attendance_settings (
 id boolean primary key default true check(id),
 latitude double precision check(latitude between -90 and 90),
 longitude double precision check(longitude between -180 and 180),
 radius_m integer not null default 80 check(radius_m in (30,50,80)),
 retention_days integer not null default 90 check(retention_days in (30,60,90,180,365)),
 check ((latitude is null) = (longitude is null))
);
insert into public.cs_attendance_settings(id) values(true);
create table public.cs_attendance_sessions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.cs_attendance_staff(user_id),
 work_day date not null,
 clock_in timestamptz not null,
 clock_out timestamptz,
 status text not null default 'open' check(status in ('open','closed','missing','resolved')),
 in_distance_m double precision check(in_distance_m>=0),
 out_distance_m double precision check(out_distance_m>=0),
 in_photo text unique,
 out_photo text unique,
 check(clock_out is null or clock_out>clock_in),
 check ((status in ('closed','resolved')) = (clock_out is not null)),
 check(work_day=((clock_in at time zone 'Asia/Manila')-interval '1 hour')::date)
);
create unique index cs_attendance_one_open on public.cs_attendance_sessions(user_id) where status='open';
create index cs_attendance_day on public.cs_attendance_sessions(work_day,user_id);
create table public.cs_attendance_audit (
 id bigint generated always as identity primary key,
 session_id uuid not null references public.cs_attendance_sessions(id),
 actor uuid not null references public.cs_attendance_staff(user_id),
 reason text not null check(length(trim(reason))>0),
 prior_record jsonb,
 revised_record jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.cs_attendance_staff enable row level security;
alter table public.cs_attendance_settings enable row level security;
alter table public.cs_attendance_sessions enable row level security;
alter table public.cs_attendance_audit enable row level security;
-- No browser writes: trusted backend must validate role, GPS, photo, transaction and timestamps.
revoke all on public.cs_attendance_staff,public.cs_attendance_settings,public.cs_attendance_sessions,public.cs_attendance_audit from public,anon,authenticated;
grant select on public.cs_attendance_staff,public.cs_attendance_settings,public.cs_attendance_sessions,public.cs_attendance_audit to authenticated;
create policy cs_staff_self on public.cs_attendance_staff for select to authenticated using (user_id=(select auth.uid()) and active);
create policy cs_settings_read on public.cs_attendance_settings for select to authenticated using (exists(select 1 from public.cs_attendance_staff s where s.user_id=(select auth.uid()) and s.active));
create policy cs_sessions_read on public.cs_attendance_sessions for select to authenticated using (exists(select 1 from public.cs_attendance_staff s where s.user_id=(select auth.uid()) and s.active and (s.role='admin' or s.user_id=cs_attendance_sessions.user_id)));
create policy cs_audit_read on public.cs_attendance_audit for select to authenticated using (exists(select 1 from public.cs_attendance_staff s where s.user_id=(select auth.uid()) and s.active and s.role='admin'));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('cs-attendance-selfies','cs-attendance-selfies',false,1048576,array['image/jpeg']);
-- No client storage policies added: trusted backend alone handles upload and authorized retrieval.
commit;
