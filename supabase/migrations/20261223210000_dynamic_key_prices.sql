-- Keys are now priced by adding up their models, so amounts can have up to six
-- decimals. RUN THIS ON THE LIVE DATABASE before turning on paid keys. Safe to
-- run more than once.
alter table public.triage_api_keys
  alter column spend_cap_usd type numeric,
  alter column spent_usd type numeric;
alter table public.triage_payments
  alter column credit_usd type numeric,
  alter column fee_usd type numeric,
  alter column total_usdc type numeric;

-- The payment is saved first and its key is made right after, so a payment must
-- not need an existing key.
alter table public.triage_payments drop constraint if exists triage_payments_api_key_id_fkey;
