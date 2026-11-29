create or replace function public.cs_attendance_punch(p_user uuid,p_expected text,p_lat double precision,p_lon double precision,p_accuracy double precision,p_photo text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.cs_attendance_settings%rowtype; r public.cs_attendance_sessions%rowtype; n timestamptz; d date; meters double precision;
begin
perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,0));
n:=clock_timestamp(); d:=((n at time zone 'Asia/Manila')-interval '1 hour')::date;
if not exists(select 1 from public.cs_attendance_staff where user_id=p_user and active) then raise exception 'Not enrolled'; end if;
select * into s from public.cs_attendance_settings where id;
if s.latitude is null or p_lat is null or p_lon is null or p_accuracy is null or not(p_lat between -90 and 90 and p_lon between -180 and 180 and p_accuracy between 0 and 30) then raise exception 'GPS unavailable or inaccurate'; end if;
meters:=6371000*2*asin(sqrt(least(1.0,power(sin(radians(p_lat-s.latitude)/2),2)+cos(radians(s.latitude))*cos(radians(p_lat))*power(sin(radians(p_lon-s.longitude)/2),2))));
if meters+p_accuracy>s.radius_m then raise exception 'Outside geofence or GPS uncertainty too high'; end if;
if p_photo is null or split_part(p_photo,'/',1)<>p_user::text or not exists(select 1 from storage.objects where bucket_id='cs-attendance-selfies' and name=p_photo) then raise exception 'Photo required'; end if;
update public.cs_attendance_sessions set status='missing' where user_id=p_user and status='open' and work_day<d;
select * into r from public.cs_attendance_sessions where user_id=p_user and status='open';
if (r.id is null and p_expected is distinct from 'in') or (r.id is not null and p_expected is distinct from 'out') then raise exception 'Attendance state changed; refresh'; end if;
if exists(select 1 from public.cs_attendance_sessions where user_id=p_user and greatest(clock_in,coalesce(clock_out,clock_in))>n-interval '30 seconds') then raise exception 'Please wait 30 seconds between punches'; end if;
if r.id is null then insert into public.cs_attendance_sessions(user_id,work_day,clock_in,in_distance_m,in_photo) values(p_user,d,n,meters,p_photo) returning * into r;
else update public.cs_attendance_sessions set clock_out=n,status='closed',out_distance_m=meters,out_photo=p_photo where id=r.id returning * into r; end if;
return to_jsonb(r);
end $$;
revoke all on function public.cs_attendance_punch(uuid,text,double precision,double precision,double precision,text) from public,anon,authenticated;
grant execute on function public.cs_attendance_punch(uuid,text,double precision,double precision,double precision,text) to service_role;
create or replace function public.cs_attendance_resolve(p_actor uuid,p_session uuid,p_end timestamptz,p_reason text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.cs_attendance_sessions%rowtype; old jsonb;
begin
if not exists(select 1 from public.cs_attendance_staff where user_id=p_actor and active and role='admin') then raise exception 'Admin required'; end if;
select * into r from public.cs_attendance_sessions where id=p_session for update;
if r.id is null or r.status<>'missing' or p_end is null or p_end<=r.clock_in or p_end>least(now(),((r.work_day+1)::timestamp+interval '1 hour') at time zone 'Asia/Manila') or coalesce(length(trim(p_reason)),0)<3 then raise exception 'Invalid correction'; end if;
old:=to_jsonb(r);
update public.cs_attendance_sessions set clock_out=p_end,status='resolved' where id=p_session returning * into r;
insert into public.cs_attendance_audit(session_id,actor,reason,prior_record,revised_record) values(r.id,p_actor,p_reason,old,to_jsonb(r));
return to_jsonb(r);
end $$;
revoke all on function public.cs_attendance_resolve(uuid,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.cs_attendance_resolve(uuid,uuid,timestamptz,text) to service_role;
