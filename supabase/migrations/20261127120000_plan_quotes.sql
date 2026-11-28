-- Price my plans (greencabinetsny.com/price-my-plans).
-- Quotes built from customer plans. Only edge functions (service role) read or
-- write these tables: RLS is on with no policies, so the anon key gets nothing.

create table if not exists public.plan_quotes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'draft' check (status in ('draft', 'new', 'sent', 'won', 'lost')),
  role text not null default 'homeowner' check (role in ('homeowner', 'designer', 'contractor')),
  customer jsonb not null default '{}'::jsonb,
  spec jsonb not null default '{}'::jsonb,
  read jsonb,
  pricing jsonb,
  customer_price jsonb,
  final jsonb,
  files jsonb not null default '{}'::jsonb,
  renders jsonb not null default '{}'::jsonb,
  view_token_hash text not null,
  admin_token_hash text not null,
  ip text,
  user_agent text
);

create index if not exists plan_quotes_created_at_idx on public.plan_quotes (created_at desc);
create index if not exists plan_quotes_status_idx on public.plan_quotes (status);

alter table public.plan_quotes enable row level security;

create or replace function public.plan_quotes_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists plan_quotes_touch on public.plan_quotes;
create trigger plan_quotes_touch before update on public.plan_quotes
  for each row execute function public.plan_quotes_touch();

-- Rate limits shared by every function instance (per IP and kind, counted over a window).
create table if not exists public.plan_events (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  ip text not null,
  kind text not null,
  quote_id uuid
);

create index if not exists plan_events_lookup_idx on public.plan_events (ip, kind, created_at desc);

alter table public.plan_events enable row level security;

-- Private bucket for plans, marked-up pages, 3D captures, drawings and photo renderings.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'plan-quotes',
  'plan-quotes',
  false,
  26214400,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
