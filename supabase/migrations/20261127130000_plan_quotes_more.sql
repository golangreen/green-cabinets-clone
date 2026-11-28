-- Price my plans, part 2: what plan-quote and plan-render need beyond the first table.
--
-- view_token: the customer's page link token, kept so later emails (the final
--   price) can link their page. view_token_hash stays for lookups.
-- submitted_price: the range the customer saw when they sent their plans
--   (customer_price follows the owner's later edits).
-- emails: one entry per email kind ("receipt", "owner", "final-<n>"): who
--   claimed it, when it was sent, Resend's id. Makes finalize idempotent.
-- plan_events.detail: what a rate-limited event was about (area and view of
--   a photo render), so per-area limits count across function instances.
--
-- Helper functions are for the service role only (edge functions).

alter table public.plan_quotes add column if not exists view_token text;
alter table public.plan_quotes add column if not exists submitted_price jsonb;
alter table public.plan_quotes add column if not exists emails jsonb not null default '{}'::jsonb;

alter table public.plan_events add column if not exists detail text;
create index if not exists plan_events_quote_idx on public.plan_events (quote_id, kind, detail);

-- Count recent events for (ip, kind) and, when under the limit, record one.
-- Returns false when the limit is reached.
create or replace function public.plan_rate_hit(
  p_ip text,
  p_kind text,
  p_max int,
  p_window_seconds int,
  p_quote uuid default null,
  p_detail text default null
) returns boolean
language plpgsql
set search_path = public
as $$
declare
  n int;
begin
  select count(*) into n
    from public.plan_events
   where ip = p_ip
     and kind = p_kind
     and created_at > now() - make_interval(secs => p_window_seconds);
  if n >= p_max then
    return false;
  end if;
  insert into public.plan_events (ip, kind, quote_id, detail) values (p_ip, p_kind, p_quote, p_detail);
  return true;
end $$;

-- Merge one key into a jsonb column (renders or emails) without a
-- read-modify-write race between function instances.
create or replace function public.plan_quote_put(p_id uuid, p_col text, p_key text, p_value jsonb)
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_col = 'renders' then
    update public.plan_quotes
       set renders = coalesce(renders, '{}'::jsonb) || jsonb_build_object(p_key, p_value)
     where id = p_id;
  elsif p_col = 'emails' then
    update public.plan_quotes
       set emails = coalesce(emails, '{}'::jsonb) || jsonb_build_object(p_key, p_value)
     where id = p_id;
  else
    raise exception 'plan_quote_put: column not allowed';
  end if;
end $$;

-- Claim the right to send one email. True for exactly one caller unless the
-- email was already sent; a claim that never finished goes stale after
-- p_stale_seconds so a retry can take over.
create or replace function public.plan_quote_claim_email(p_id uuid, p_key text, p_stale_seconds int default 120)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  ok boolean;
begin
  update public.plan_quotes
     set emails = coalesce(emails, '{}'::jsonb) || jsonb_build_object(p_key, jsonb_build_object('claimed', now()))
   where id = p_id
     and (
       not (coalesce(emails, '{}'::jsonb) ? p_key)
       or (
         (emails -> p_key ->> 'sent') is null
         and coalesce((emails -> p_key ->> 'claimed')::timestamptz, 'epoch'::timestamptz)
             < now() - make_interval(secs => p_stale_seconds)
       )
     )
  returning true into ok;
  return coalesce(ok, false);
end $$;

revoke all on function public.plan_rate_hit(text, text, int, int, uuid, text) from public, anon, authenticated;
revoke all on function public.plan_quote_put(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.plan_quote_claim_email(uuid, text, int) from public, anon, authenticated;
grant execute on function public.plan_rate_hit(text, text, int, int, uuid, text) to service_role;
grant execute on function public.plan_quote_put(uuid, text, text, jsonb) to service_role;
grant execute on function public.plan_quote_claim_email(uuid, text, int) to service_role;
