-- How each Triage API key picks its models. Already applied to the live
-- database; kept here for new setups. Safe to run more than once.
alter table public.triage_api_keys add column if not exists job text;
alter table public.triage_api_keys add column if not exists filters jsonb;
alter table public.triage_api_keys add column if not exists routing_mode text;
alter table public.triage_api_keys add column if not exists selected_models jsonb;
