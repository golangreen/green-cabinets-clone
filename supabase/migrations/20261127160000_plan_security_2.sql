-- Price my plans: security pass 2 (2026-11-27).
--
-- 1. Owner edits wait in a draft (draft_spec, draft_pricing). The customer's page keeps
--    showing what they sent (spec, customer_price) until the owner sends the final price,
--    which promotes the draft. plan_draft_photos() promotes or drops owner photos made
--    from a draft (renders keys "draft:<area>-<view>").
-- 2. Customer links expire: view_expires_at, 400 days, renewed when a final price goes out.
-- 3. plan_hit(): a limit may carry a "name", returned instead of its scope when it is hit,
--    so one call can hold an hourly and a daily cap on the same scope.
-- 4. Cleanup without a cron job: plan_cleanup_claim() lets one caller a day run it
--    (plan_settings key "last_cleanup"), plan_cleanup_rows() deletes old drafts and events
--    and blanks the IP address and browser of designs older than 30 days.
--
-- Every function here is for the service role (edge functions) only.

-- 1, 2 ----------------------------------------------------------------------
alter table public.plan_quotes add column if not exists draft_spec jsonb;
alter table public.plan_quotes add column if not exists draft_pricing jsonb;
alter table public.plan_quotes add column if not exists view_expires_at timestamptz;

update public.plan_quotes
   set view_expires_at = created_at + interval '400 days'
 where view_expires_at is null;

alter table public.plan_quotes alter column view_expires_at set default (now() + interval '400 days');

-- Promote (p_promote = true) or drop owner photos made from a draft. Returns the storage
-- paths no longer used, for the caller to delete through the Storage API.
create or replace function public.plan_draft_photos(p_id uuid, p_promote boolean)
returns text[]
language plpgsql
set search_path = public
as $$
declare
  src jsonb;
  cur jsonb;
  k text;
  v jsonb;
  base text;
  gone text[] := '{}';
begin
  select coalesce(renders, '{}'::jsonb) into src from public.plan_quotes where id = p_id for update;
  if not found then
    return gone;
  end if;
  cur := src;
  for k, v in select e.key, e.value from jsonb_each(src) e where e.key like 'draft:%' loop
    base := substr(k, 7);
    cur := cur - k;
    if p_promote then
      if cur ? base and (cur -> base ->> 'path') is distinct from (v ->> 'path') and (cur -> base ->> 'path') is not null then
        gone := gone || (cur -> base ->> 'path');
      end if;
      cur := cur || jsonb_build_object(base, v - 'draft');
    elsif (v ->> 'path') is not null then
      gone := gone || (v ->> 'path');
    end if;
  end loop;
  if cur is distinct from src then
    update public.plan_quotes set renders = cur where id = p_id;
  end if;
  return gone;
end $$;

-- 3 -------------------------------------------------------------------------
-- p_limits: [{"scope": "ip" | "global" | "quote" | "quote-detail" | "detail", "max": n, "seconds": s, "name"?: text}, ...]
-- Returns null when every limit passes (and records one event), else the name (or scope) of the limit hit.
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
      return coalesce(nullif(l ->> 'name', ''), s);
    end if;
  end loop;
  insert into public.plan_events (ip, kind, quote_id, detail)
  values (coalesce(nullif(p_ip, ''), 'unknown'), p_kind, p_quote, p_detail);
  return null;
end $$;

-- 4 -------------------------------------------------------------------------
-- True for exactly one caller when the last cleanup is older than p_every_seconds
-- (0 = always, for the cron job), and stamps the time.
create or replace function public.plan_cleanup_claim(p_every_seconds int default 86400)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  ok boolean;
begin
  insert into public.plan_settings (key, value, updated_at)
  values ('last_cleanup', to_jsonb(now()), now())
  on conflict (key) do update
     set value = excluded.value, updated_at = now()
   where public.plan_settings.updated_at <= now() - make_interval(secs => greatest(0, coalesce(p_every_seconds, 86400)))
  returning true into ok;
  return coalesce(ok, false);
end $$;

-- The database part of cleanup. Drafts (never sent) older than p_draft_days go (sent designs
-- never); plan_events older than p_event_days go; designs older than p_ip_days lose their IP
-- address and browser. Returns {"drafts": [ids], "events": n, "scrubbed": n}; the caller
-- deletes the drafts' files through the Storage API.
create or replace function public.plan_cleanup_rows(
  p_draft_days int default 7,
  p_event_days int default 30,
  p_ip_days int default 30,
  p_max int default 500
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  ids uuid[];
  ev int;
  scrubbed int;
begin
  with old as (
    select id from public.plan_quotes
     where status = 'draft'
       and created_at < now() - make_interval(days => greatest(1, p_draft_days))
     order by created_at
     limit greatest(1, least(coalesce(p_max, 500), 5000))
  ), gone as (
    delete from public.plan_quotes q
     using old
     where q.id = old.id
       and q.status = 'draft'
    returning q.id
  )
  select coalesce(array_agg(id), '{}') into ids from gone;

  delete from public.plan_events where created_at < now() - make_interval(days => greatest(1, p_event_days));
  get diagnostics ev = row_count;

  update public.plan_quotes
     set ip = null, user_agent = null
   where created_at < now() - make_interval(days => greatest(1, p_ip_days))
     and (ip is not null or user_agent is not null);
  get diagnostics scrubbed = row_count;

  return jsonb_build_object('drafts', to_jsonb(ids), 'events', ev, 'scrubbed', scrubbed);
end $$;

revoke all on function public.plan_draft_photos(uuid, boolean) from public, anon, authenticated;
revoke all on function public.plan_hit(text, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.plan_cleanup_claim(int) from public, anon, authenticated;
revoke all on function public.plan_cleanup_rows(int, int, int, int) from public, anon, authenticated;
grant execute on function public.plan_draft_photos(uuid, boolean) to service_role;
grant execute on function public.plan_hit(text, text, uuid, text, jsonb) to service_role;
grant execute on function public.plan_cleanup_claim(int) to service_role;
grant execute on function public.plan_cleanup_rows(int, int, int, int) to service_role;
