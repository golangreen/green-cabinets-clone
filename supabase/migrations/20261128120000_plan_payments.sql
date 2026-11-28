-- Price my plans: the first design is free, later designs are paid (owner, 2026-11-28).
-- Only edge functions (service role) read or write these: RLS on, no policies.

-- One key per person (lower case, no +tag, no Gmail dots), so a returning customer is known.
alter table public.plan_quotes add column if not exists email_key text;
-- Paying for a design: needed, plan, Stripe session, paid (see _shared/plans/paywall.ts).
alter table public.plan_quotes add column if not exists payment jsonb;

update public.plan_quotes
set email_key = lower(trim(customer->>'email'))
where email_key is null and customer ? 'email';

create index if not exists plan_quotes_email_key_idx on public.plan_quotes (email_key, status);

-- Monthly plan members, kept in step with Stripe by its webhook.
create table if not exists public.plan_members (
  email_key text primary key,
  email text not null,
  stripe_customer text,
  subscription text unique,
  status text not null default 'incomplete',
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.plan_members enable row level security;

-- Each Stripe event is handled once (Stripe sends again until it gets a 200).
create table if not exists public.plan_stripe_events (
  id text primary key,
  type text not null,
  created_at timestamptz not null default now()
);
alter table public.plan_stripe_events enable row level security;
