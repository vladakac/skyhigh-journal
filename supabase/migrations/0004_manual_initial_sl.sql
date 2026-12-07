-- =====================================================================
-- Ručni unos početnog SL-a za trejdove gde ga EA nije video
-- (zatvoreni pre pokretanja EA-a, ili je SL u istoriji već bio pomeren)
-- Pokreni u Supabase: SQL Editor -> New query -> Run
-- =====================================================================

alter table public.trades
  add column initial_sl_manual boolean not null default false;

grant update (initial_sl, initial_risk, initial_sl_manual) on public.trades to authenticated;

-- EA i dalje nikad ne prepisuje već upisan početni SL/rizik
-- (sync_ingest koristi coalesce(t.initial_sl, ...) i coalesce(t.initial_risk, ...)).
