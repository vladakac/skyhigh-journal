-- =====================================================================
-- Backtest: strategije, korisnička podešavanja i backtest trejdovi
-- Pokreni u Supabase: SQL Editor -> New query -> Run
-- =====================================================================

-- ---------------------------------------------------------------------
-- Strategije (zajedničke za backtest i live trejdove)
-- ---------------------------------------------------------------------
create table public.strategies (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  description text,
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (user_id, name)
);

alter table public.strategies enable row level security;

create policy "strategies: own rows" on public.strategies
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.strategies from anon, authenticated;
grant select, delete on public.strategies to authenticated;
grant insert (name, description, archived), update (name, description, archived)
  on public.strategies to authenticated;

-- ---------------------------------------------------------------------
-- Korisnička podešavanja (jedan red po korisniku)
-- ---------------------------------------------------------------------
create table public.user_settings (
  user_id          uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  timeframes       text[] not null default '{1m,5m,15m,30m,1h,4h,1D}',
  default_risk_pct numeric not null default 0.5,
  updated_at       timestamptz not null default now()
);

alter table public.user_settings enable row level security;

create policy "settings: own row" on public.user_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.user_settings from anon, authenticated;
grant select on public.user_settings to authenticated;
grant insert (timeframes, default_risk_pct, updated_at), update (timeframes, default_risk_pct, updated_at)
  on public.user_settings to authenticated;

-- ---------------------------------------------------------------------
-- Backtest trejdovi (potpuno odvojeni od pravih trejdova)
-- ---------------------------------------------------------------------
create table public.backtest_trades (
  id            bigint generated always as identity primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  strategy_id   uuid references public.strategies (id) on delete set null,
  source        text not null default 'manual' check (source in ('manual', 'tradingview')),
  symbol        text not null,
  exchange      text,
  timeframe     text,
  direction     text not null check (direction in ('long', 'short')),
  entry_time    timestamptz,
  entry_price   numeric not null,
  sl_price      numeric not null,
  tp_price      numeric,
  tick_size     numeric,
  rr            numeric,
  risk_pct      numeric,
  status        text not null default 'open' check (status in ('open', 'closed')),
  outcome       text check (outcome in ('tp', 'sl', 'be', 'manual')),
  result_r      numeric,
  entry_reason  text,
  tp_reason     text,
  notes         text,
  tags          text[] not null default '{}',
  screenshots   text[] not null default '{}',
  raw           jsonb,               -- originalni podaci iz TradingView-a (za proveru)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check ((status = 'open' and outcome is null) or (status = 'closed' and outcome is not null))
);

create index backtest_trades_user_time_idx on public.backtest_trades (user_id, entry_time desc);
create index backtest_trades_strategy_idx on public.backtest_trades (strategy_id);

alter table public.backtest_trades enable row level security;

create policy "backtests: own rows" on public.backtest_trades
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.backtest_trades from anon, authenticated;
-- user_id se postavlja automatski, a RLS ne dozvoljava upis za tuđi nalog
grant select, insert, update, delete on public.backtest_trades to authenticated;

-- ---------------------------------------------------------------------
-- Strategija i na pravim trejdovima
-- ---------------------------------------------------------------------
alter table public.trades
  add column strategy_id uuid references public.strategies (id) on delete set null;

grant update (strategy_id) on public.trades to authenticated;
