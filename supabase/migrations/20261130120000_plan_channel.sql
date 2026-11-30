-- Price my plans: where a design was sent from. Designs from the iPhone app stay free (owner, 2026-11-30).
-- Additive: every existing and website design is 'web'.
alter table public.plan_quotes add column if not exists channel text not null default 'web' check (channel in ('web','app'));
