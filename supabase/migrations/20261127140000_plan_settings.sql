-- Price my plans: private settings (service role only). Key "rates" holds a backup
-- of our real pricing rates, which are not in git.
create table if not exists public.plan_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.plan_settings enable row level security;
