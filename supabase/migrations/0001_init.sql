-- =====================================================================
-- Trading Journal - početna šema
-- Pokreni ceo fajl jednom u Supabase: SQL Editor -> New query -> Run
-- =====================================================================

-- ---------------------------------------------------------------------
-- Nalozi (svaki MT4/MT5/cTrader nalog koji pratiš)
-- ---------------------------------------------------------------------
create table public.accounts (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name               text not null,
  account_type       text not null default 'funded'
                     check (account_type in ('challenge', 'verification', 'funded', 'live', 'demo')),
  platform           text not null default 'mt4',
  -- pravila (npr. FTMO): procenti od početnog balansa
  initial_balance    numeric,
  max_daily_loss_pct numeric,
  max_loss_pct       numeric,
  profit_target_pct  numeric,
  -- API ključ za EA (čuva se samo SHA-256 hash, nikad sam ključ)
  api_key_hash       text unique,
  -- podaci koje upisuje EA
  account_number     text,
  server             text,
  broker             text,
  currency           text,
  balance            numeric,
  equity             numeric,
  margin             numeric,
  free_margin        numeric,
  leverage           integer,
  read_only          boolean,
  ea_version         text,
  last_sync_at       timestamptz,
  created_at         timestamptz not null default now()
);

create index accounts_user_idx on public.accounts (user_id);

-- ---------------------------------------------------------------------
-- Trejdovi (otvorene i zatvorene pozicije + balance operacije)
-- ---------------------------------------------------------------------
create table public.trades (
  id            bigint generated always as identity primary key,
  account_id    uuid not null references public.accounts (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  ticket        bigint not null,
  type          text not null check (type in ('buy', 'sell', 'balance', 'credit')),
  status        text not null default 'closed' check (status in ('open', 'closed', 'missing')),
  symbol        text,
  lots          numeric,
  open_time     timestamptz,
  close_time    timestamptz,
  open_price    numeric,
  close_price   numeric,
  sl            numeric,
  tp            numeric,
  initial_sl    numeric,
  initial_risk  numeric,            -- novac u riziku po prvom viđenom SL-u (za R)
  commission    numeric not null default 0,
  swap          numeric not null default 0,
  profit        numeric not null default 0,
  net_profit    numeric generated always as (profit + swap + commission) stored,
  min_profit    numeric,            -- najveći floating minus (MAE, u novcu)
  max_profit    numeric,            -- najveći floating plus (MFE, u novcu)
  magic         bigint,
  comment       text,
  -- journal polja (upisuje korisnik)
  setup         text,
  tags          text[] not null default '{}',
  rating        smallint check (rating between 1 and 5),
  notes         text,
  screenshots   text[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (account_id, ticket)
);

create index trades_user_close_idx on public.trades (user_id, close_time desc);
create index trades_account_status_idx on public.trades (account_id, status);

-- ---------------------------------------------------------------------
-- Snimci balansa/equity-ja (za krivu equity-ja i praćenje tokom trejda)
-- ---------------------------------------------------------------------
create table public.equity_snapshots (
  id          bigint generated always as identity primary key,
  account_id  uuid not null references public.accounts (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  ts          timestamptz not null,
  balance     numeric,
  equity      numeric,
  margin      numeric
);

create index equity_snapshots_account_ts_idx on public.equity_snapshots (account_id, ts);

-- ---------------------------------------------------------------------
-- Row Level Security: svaki korisnik vidi samo svoje podatke
-- ---------------------------------------------------------------------
alter table public.accounts enable row level security;
alter table public.trades enable row level security;
alter table public.equity_snapshots enable row level security;

create policy "accounts: own rows" on public.accounts
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "trades: read own" on public.trades
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "trades: update own journal fields" on public.trades
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "snapshots: read own" on public.equity_snapshots
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Kolone koje korisnik sme da menja iz aplikacije (ostalo upisuje samo EA)
revoke all on public.accounts, public.trades, public.equity_snapshots from anon, authenticated;

grant select, delete on public.accounts to authenticated;
grant insert (name, account_type, platform, initial_balance, max_daily_loss_pct, max_loss_pct, profit_target_pct, api_key_hash)
  on public.accounts to authenticated;
grant update (name, account_type, initial_balance, max_daily_loss_pct, max_loss_pct, profit_target_pct, api_key_hash)
  on public.accounts to authenticated;

grant select on public.trades to authenticated;
grant update (setup, tags, rating, notes, screenshots, updated_at) on public.trades to authenticated;

grant select on public.equity_snapshots to authenticated;

-- ---------------------------------------------------------------------
-- Prijem podataka od EA-a. Poziva je samo Cloudflare funkcija
-- (service role), nikad browser.
-- ---------------------------------------------------------------------
create or replace function public.sync_ingest(p_key_hash text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_acc      public.accounts;
  v_login    text := p_payload #>> '{account,login}';
  v_upserted integer := 0;
  v_missing  integer := 0;
begin
  select * into v_acc from public.accounts where api_key_hash = p_key_hash;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_api_key');
  end if;

  -- jedan API ključ = jedan MT4 nalog
  if v_acc.account_number is not null and v_login is not null and v_acc.account_number <> v_login then
    return jsonb_build_object('ok', false, 'error', 'account_mismatch',
                              'expected_login', v_acc.account_number);
  end if;

  update public.accounts a set
    account_number = coalesce(v_login, a.account_number),
    server         = coalesce(p_payload #>> '{account,server}', a.server),
    broker         = coalesce(p_payload #>> '{account,company}', a.broker),
    currency       = coalesce(p_payload #>> '{account,currency}', a.currency),
    balance        = coalesce((p_payload #>> '{account,balance}')::numeric, a.balance),
    equity         = coalesce((p_payload #>> '{account,equity}')::numeric, a.equity),
    margin         = coalesce((p_payload #>> '{account,margin}')::numeric, a.margin),
    free_margin    = coalesce((p_payload #>> '{account,free_margin}')::numeric, a.free_margin),
    leverage       = coalesce((p_payload #>> '{account,leverage}')::integer, a.leverage),
    read_only      = coalesce((p_payload #>> '{account,read_only}')::boolean, a.read_only),
    ea_version     = coalesce(p_payload ->> 'ea_version', a.ea_version),
    last_sync_at   = now()
  where a.id = v_acc.id;

  insert into public.trades as t (
    account_id, user_id, ticket, type, status, symbol, lots,
    open_time, close_time, open_price, close_price, sl, tp,
    initial_sl, initial_risk, commission, swap, profit,
    min_profit, max_profit, magic, comment
  )
  select
    v_acc.id, v_acc.user_id, r.ticket, r.type,
    case when r.status = 'open' then 'open' else 'closed' end,
    nullif(r.symbol, ''), r.lots,
    to_timestamp(nullif(r.open_time, 0)), to_timestamp(nullif(r.close_time, 0)),
    nullif(r.open_price, 0), nullif(r.close_price, 0), nullif(r.sl, 0), nullif(r.tp, 0),
    nullif(r.sl, 0), nullif(r.risk_money, 0),
    coalesce(r.commission, 0), coalesce(r.swap, 0), coalesce(r.profit, 0),
    r.min_profit, r.max_profit, r.magic, nullif(r.comment, '')
  from jsonb_to_recordset(coalesce(p_payload -> 'trades', '[]'::jsonb)) as r (
    ticket bigint, type text, status text, symbol text, lots numeric,
    open_time bigint, close_time bigint, open_price numeric, close_price numeric,
    sl numeric, tp numeric, risk_money numeric, commission numeric, swap numeric,
    profit numeric, min_profit numeric, max_profit numeric, magic bigint, comment text
  )
  where r.type in ('buy', 'sell', 'balance', 'credit')
  on conflict (account_id, ticket) do update set
    type         = excluded.type,
    status       = case when t.status = 'closed' then 'closed' else excluded.status end,
    symbol       = excluded.symbol,
    lots         = excluded.lots,
    open_time    = excluded.open_time,
    close_time   = coalesce(excluded.close_time, t.close_time),
    open_price   = excluded.open_price,
    close_price  = coalesce(excluded.close_price, t.close_price),
    sl           = excluded.sl,
    tp           = excluded.tp,
    initial_sl   = coalesce(t.initial_sl, excluded.initial_sl),
    initial_risk = coalesce(t.initial_risk, excluded.initial_risk),
    commission   = excluded.commission,
    swap         = excluded.swap,
    profit       = excluded.profit,
    min_profit   = least(t.min_profit, excluded.min_profit),
    max_profit   = greatest(t.max_profit, excluded.max_profit),
    magic        = excluded.magic,
    comment      = excluded.comment,
    updated_at   = now();
  get diagnostics v_upserted = row_count;

  -- Pozicije koje su bile otvorene, a EA ih više ne vidi ni otvorene ni u istoriji
  if p_payload ? 'open_tickets' then
    update public.trades t set status = 'missing', updated_at = now()
    where t.account_id = v_acc.id
      and t.status = 'open'
      and not (t.ticket = any (
        select jsonb_array_elements_text(p_payload -> 'open_tickets')::bigint
      ));
    get diagnostics v_missing = row_count;
  end if;

  if p_payload ? 'snapshot' then
    insert into public.equity_snapshots (account_id, user_id, ts, balance, equity, margin)
    values (
      v_acc.id, v_acc.user_id,
      to_timestamp((p_payload #>> '{snapshot,ts}')::bigint),
      (p_payload #>> '{snapshot,balance}')::numeric,
      (p_payload #>> '{snapshot,equity}')::numeric,
      (p_payload #>> '{snapshot,margin}')::numeric
    );
  end if;

  return jsonb_build_object('ok', true, 'upserted', v_upserted, 'missing', v_missing);
end;
$$;

revoke all on function public.sync_ingest(text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_ingest(text, jsonb) to service_role;

-- ---------------------------------------------------------------------
-- Realtime: aplikacija se osvežava čim EA pošalje nove podatke
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.accounts, public.trades;

-- ---------------------------------------------------------------------
-- Storage za screenshotove trejdova (privatno, folder = user id)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('screenshots', 'screenshots', false)
on conflict (id) do nothing;

create policy "screenshots: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "screenshots: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "screenshots: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
