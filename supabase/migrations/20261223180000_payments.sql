-- USDC payments for prepaid model credits, written by POST /api/v1/payments/record.
-- The table already exists in the live database, where "create table" is skipped;
-- it is kept here for new setups. Safe to run more than once.
create table if not exists public.triage_payments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner_wallet text not null,
  api_key_id uuid not null,
  credit_usd numeric not null,
  fee_usd numeric not null,
  total_usdc numeric not null,
  tx_hash text not null,
  chain text not null default 'base',
  status text not null
);

-- RUN THIS ON THE LIVE DATABASE TOO: one transaction can only pay once, even if
-- two requests arrive together.
create unique index if not exists triage_payments_tx_hash_key on public.triage_payments (tx_hash);
create index if not exists triage_payments_owner_wallet_idx on public.triage_payments (owner_wallet);

-- The server's key passes this by; nobody else can read the table.
alter table public.triage_payments enable row level security;
