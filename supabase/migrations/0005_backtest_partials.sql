-- =====================================================================
-- Backtest: partiali i maksimalni R
-- Pokreni u Supabase: SQL Editor -> New query -> Run
-- =====================================================================

-- Partiali: [{ "r": 3, "pct": 50 }, ...]  (na kom R je zatvoren deo i koliki % pozicije)
-- Ostatak pozicije (100% - zbir) se zatvara po ishodu trejda (TP / SL / BE / ručno).
-- result_r je ukupan ostvaren R: zbir (pct/100 * r) za partiale + ostatak.
alter table public.backtest_trades
  add column partials jsonb not null default '[]'::jsonb
    check (jsonb_typeof(partials) = 'array'),
  -- koliko je cena najdalje otišla u tvoju korist (u R); informacija, ne ulazi u profit
  add column max_r numeric check (max_r is null or max_r >= 0);
