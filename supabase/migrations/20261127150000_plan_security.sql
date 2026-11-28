-- Price my plans: security pass (2026-11-27).
--
-- 1. The plan-quotes bucket no longer takes SVG (it can carry scripts).
-- 2. Owner review links expire: admin_token_expires_at (90 days from the owner email).
--    Links already sent keep working for 90 days from their design's creation.
-- 3. plan_hit(): checks several limits at once (per IP, per design, per room and view,
--    per hashed email address, or across everyone) and records the event. One kind at
--    a time (advisory lock), so instances cannot overshoot a cap together.
-- 4. plan_guard_upload: customer uploads (signed upload links) only to paths planned at
--    create, never bigger than planned, at most 120 MB per design, only while the design
--    is a draft and at most 60 minutes after create. After finalize the links are dead.
-- 5. Cleanup helpers for the plan-quote "cleanup" action, its key, and
--    plan_cleanup_enable() which turns on pg_cron + pg_net and schedules it daily.
--
-- Every function here is for the service role (edge functions) or the owner only.

-- 1 -------------------------------------------------------------------------
update storage.buckets
   set allowed_mime_types = array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'],
       file_size_limit = 26214400
 where id = 'plan-quotes';

-- 2 -------------------------------------------------------------------------
alter table public.plan_quotes add column if not exists admin_token_expires_at timestamptz;

update public.plan_quotes
   set admin_token_expires_at = created_at + interval '90 days'
 where admin_token_expires_at is null
   and status <> 'draft';

-- 3 -------------------------------------------------------------------------
create index if not exists plan_events_kind_time_idx on public.plan_events (kind, created_at desc);
create index if not exists plan_events_kind_detail_idx on public.plan_events (kind, detail, created_at desc);
create index if not exists plan_events_created_idx on public.plan_events (created_at);
create index if not exists plan_quotes_status_created_idx on public.plan_quotes (status, created_at);

-- p_limits: [{"scope": "ip" | "global" | "quote" | "quote-detail" | "detail", "max": n, "seconds": s}, ...]
-- Returns null when every limit passes (and records one event), else the scope that was hit.
create or replace function public.plan_hit(
  p_kind text,
  p_ip text,
  p_quote uuid,
  p_detail text,
  p_limits jsonb
) returns text
language plpgsql
set search_path = public
as $$
declare
  l jsonb;
  s text;
  mx int;
  since timestamptz;
  n int;
begin
  perform pg_advisory_xact_lock(hashtext('plan_hit:' || p_kind));
  for l in select value from jsonb_array_elements(coalesce(p_limits, '[]'::jsonb)) loop
    s := l ->> 'scope';
    mx := (l ->> 'max')::int;
    since := now() - make_interval(secs => coalesce((l ->> 'seconds')::double precision, 86400));
    if s = 'ip' then
      select count(*) into n from public.plan_events where kind = p_kind and ip = p_ip and created_at > since;
    elsif s = 'global' then
      select count(*) into n from public.plan_events where kind = p_kind and created_at > since;
    elsif s = 'quote' then
      select count(*) into n from public.plan_events where kind = p_kind and quote_id = p_quote and created_at > since;
    elsif s = 'quote-detail' then
      select count(*) into n from public.plan_events where kind = p_kind and quote_id = p_quote and detail = p_detail and created_at > since;
    elsif s = 'detail' then
      select count(*) into n from public.plan_events where kind = p_kind and detail = p_detail and created_at > since;
    else
      raise exception 'plan_hit: unknown scope %', s;
    end if;
    if n >= mx then
      return s;
    end if;
  end loop;
  insert into public.plan_events (ip, kind, quote_id, detail)
  values (coalesce(nullif(p_ip, ''), 'unknown'), p_kind, p_quote, p_detail);
  return null;
end $$;

revoke all on function public.plan_hit(text, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.plan_hit(text, text, uuid, text, jsonb) to service_role;

-- 4 -------------------------------------------------------------------------
create or replace function public.plan_guard_upload() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  parts text[];
  qid uuid;
  q record;
  declared bigint;
  sz bigint;
  used bigint;
begin
  if new.bucket_id is distinct from 'plan-quotes' then
    return new;
  end if;
  parts := string_to_array(new.name, '/');
  -- Only the customer folders; photos/ is written by plan-render with the service role.
  if coalesce(array_length(parts, 1), 0) <> 3 or parts[2] not in ('plan', 'marked', 'render3d', 'drawing') then
    return new;
  end if;
  begin
    qid := parts[1]::uuid;
  exception when others then
    raise exception 'plan upload: not allowed';
  end;
  select status, created_at, files into q from public.plan_quotes where id = qid;
  if not found then
    raise exception 'plan upload: not allowed';
  end if;
  if q.status <> 'draft' or q.created_at < now() - interval '60 minutes' then
    raise exception 'plan upload: this upload link has expired';
  end if;
  select (f ->> 'size')::bigint into declared
    from jsonb_array_elements(coalesce(q.files -> 'planned', '[]'::jsonb)) as f
   where f ->> 'path' = new.name
   limit 1;
  if declared is null then
    raise exception 'plan upload: not allowed';
  end if;
  sz := coalesce((new.metadata ->> 'size')::bigint, 0);
  if sz > declared then
    raise exception 'plan upload: this file is bigger than planned';
  end if;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0) into used
    from storage.objects o
   where o.bucket_id = 'plan-quotes'
     and o.name like parts[1] || '/%'
     and o.id is distinct from new.id;
  if used + sz > 125829120 then
    raise exception 'plan upload: too much for one design';
  end if;
  return new;
end $$;

revoke all on function public.plan_guard_upload() from public, anon, authenticated;

drop trigger if exists plan_guard_upload_insert on storage.objects;
create trigger plan_guard_upload_insert
  before insert on storage.objects
  for each row execute function public.plan_guard_upload();

drop trigger if exists plan_guard_upload_update on storage.objects;
create trigger plan_guard_upload_update
  before update of name, metadata on storage.objects
  for each row
  when (old.name is distinct from new.name or old.metadata is distinct from new.metadata)
  execute function public.plan_guard_upload();

-- 5 -------------------------------------------------------------------------
-- Object names of some designs (for deleting their files through the Storage API).
create or replace function public.plan_object_names(p_ids uuid[]) returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'plan-quotes'
     and split_part(o.name, '/', 1) in (select unnest(p_ids)::text);
$$;

-- Files older than a day whose design no longer exists.
create or replace function public.plan_orphan_objects(p_limit int default 1000) returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'plan-quotes'
     and o.created_at < now() - interval '1 day'
     and not exists (select 1 from public.plan_quotes q where q.id::text = split_part(o.name, '/', 1))
   limit greatest(1, least(coalesce(p_limit, 1000), 5000));
$$;

revoke all on function public.plan_object_names(uuid[]) from public, anon, authenticated;
revoke all on function public.plan_orphan_objects(int) from public, anon, authenticated;
grant execute on function public.plan_object_names(uuid[]) to service_role;
grant execute on function public.plan_orphan_objects(int) to service_role;

-- The cleanup key: made here, never leaves the database except to the cron job's request.
insert into public.plan_settings (key, value)
values ('cleanup_key', to_jsonb(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')))
on conflict (key) do nothing;

-- The owner runs this once to schedule the daily cleanup:  select public.plan_cleanup_enable();
create or replace function public.plan_cleanup_enable() returns text
language plpgsql
set search_path = public, extensions
as $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  create extension if not exists pg_net with schema extensions;
  perform cron.unschedule(jobid) from cron.job where jobname = 'plan-cleanup';
  perform cron.schedule(
    'plan-cleanup',
    '20 8 * * *',
    $job$
      select net.http_post(
        url := 'https://cqkvrqkelzdctlloobos.supabase.co/functions/v1/plan-quote',
        headers := '{"Content-Type": "application/json"}'::jsonb,
        body := jsonb_build_object(
          'action', 'cleanup',
          'key', (select value #>> '{}' from public.plan_settings where key = 'cleanup_key')
        ),
        timeout_milliseconds := 60000
      );
    $job$
  );
  return 'Daily cleanup scheduled at 08:20 UTC (job plan-cleanup).';
end $$;

revoke all on function public.plan_cleanup_enable() from public, anon, authenticated;
