-- Ties every Triage API key to the wallet that created it (lowercase 0x address).
-- Safe to run more than once. Run it before deploying the wallet sign-in release.
alter table public.triage_api_keys add column if not exists owner_wallet text;

create index if not exists triage_api_keys_owner_wallet_idx
  on public.triage_api_keys (owner_wallet, created_at desc);

-- Keys made before this have no owner. They keep working, but nobody can list
-- or revoke them on the site. To switch them all off, run:
--   update public.triage_api_keys set revoked = true where owner_wallet is null;
