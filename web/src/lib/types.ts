import { riskFromInitialSl } from "./risk.ts";

export type AccountType = "challenge" | "verification" | "funded" | "live" | "demo";

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  challenge: "Challenge",
  verification: "Verification",
  funded: "Funded",
  live: "Live",
  demo: "Demo",
};

export interface Account {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  platform: string;
  initial_balance: number | null;
  max_daily_loss_pct: number | null;
  max_loss_pct: number | null;
  profit_target_pct: number | null;
  api_key_hash: string | null;
  account_number: string | null;
  server: string | null;
  broker: string | null;
  currency: string | null;
  balance: number | null;
  equity: number | null;
  margin: number | null;
  free_margin: number | null;
  leverage: number | null;
  read_only: boolean | null;
  ea_version: string | null;
  last_sync_at: string | null;
  created_at: string;
}

export type TradeType = "buy" | "sell" | "balance" | "credit";
export type TradeStatus = "open" | "closed" | "missing";

export interface Trade {
  id: number;
  account_id: string;
  user_id: string;
  ticket: number;
  type: TradeType;
  status: TradeStatus;
  symbol: string | null;
  lots: number | null;
  open_time: string | null;
  close_time: string | null;
  open_price: number | null;
  close_price: number | null;
  sl: number | null;
  tp: number | null;
  initial_sl: number | null;
  initial_risk: number | null;
  initial_sl_manual?: boolean;
  /** rizik nije stigao od EA-a, nego je izračunat u aplikaciji iz zabeleženog SL-a */
  risk_estimated?: boolean;
  /** delovi pozicije kad je bilo partiala (MT4 pravi novi ticket za ostatak); samo u aplikaciji */
  legs?: Trade[];
  /** koliko je trejd najdalje otišao u R (iz najvećeg floating plusa); samo u aplikaciji */
  max_r?: number | null;
  commission: number;
  swap: number;
  profit: number;
  net_profit: number;
  min_profit: number | null;
  max_profit: number | null;
  magic: number | null;
  comment: string | null;
  setup: string | null;
  strategy_id: string | null;
  tags: string[];
  rating: number | null;
  notes: string | null;
  screenshots: string[];
  created_at: string;
  updated_at: string;
}

export interface EquitySnapshot {
  id: number;
  account_id: string;
  ts: string;
  balance: number | null;
  equity: number | null;
  margin: number | null;
}

export interface Strategy {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  archived: boolean;
  created_at: string;
}

export interface UserSettings {
  user_id?: string;
  timeframes: string[];
  default_risk_pct: number;
}

export const DEFAULT_SETTINGS: UserSettings = {
  timeframes: ["1m", "5m", "15m", "30m", "1h", "4h", "1D"],
  default_risk_pct: 0.5,
};

export type BacktestOutcome = "tp" | "sl" | "be" | "manual";

export const OUTCOME_LABELS: Record<BacktestOutcome, string> = {
  tp: "TP",
  sl: "SL",
  be: "BE",
  manual: "Ručno",
};

export interface BacktestTrade {
  id: number;
  user_id: string;
  strategy_id: string | null;
  source: "manual" | "tradingview";
  symbol: string;
  exchange: string | null;
  timeframe: string | null;
  direction: "long" | "short";
  entry_time: string | null;
  entry_price: number;
  sl_price: number;
  tp_price: number | null;
  tick_size: number | null;
  rr: number | null;
  risk_pct: number | null;
  /** partiali: na kom R je zatvoren koji % pozicije */
  partials: { r: number; pct: number }[];
  /** koliko je trejd najdalje otišao u R (informacija, ne ulazi u profit) */
  max_r: number | null;
  status: "open" | "closed";
  outcome: BacktestOutcome | null;
  result_r: number | null;
  entry_reason: string | null;
  tp_reason: string | null;
  notes: string | null;
  tags: string[];
  screenshots: string[];
  raw: unknown;
  created_at: string;
  updated_at: string;
}

/** Rezultat u procentima naloga = R × rizik % */
export const backtestPct = (b: BacktestTrade) =>
  b.result_r !== null && b.risk_pct !== null ? b.result_r * b.risk_pct : null;

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

/** Gubitak sme da bude do 1,5× rastojanja do SL-a (proklizavanje, gap); više znači da je SL pomeren */
const MAX_LOSS_VS_SL = 1.5;

/** Ujednačava red iz baze/realtime-a (realtime ne šalje generisane kolone, a numeric ume da stigne kao string) */
export function normalizeTrade(raw: Trade): Trade {
  const profit = num(raw.profit) ?? 0;
  const swap = num(raw.swap) ?? 0;
  const commission = num(raw.commission) ?? 0;
  const t: Trade = {
    ...raw,
    profit, swap, commission,
    net_profit: num(raw.net_profit) ?? profit + swap + commission,
    lots: num(raw.lots),
    open_price: num(raw.open_price),
    close_price: num(raw.close_price),
    sl: num(raw.sl),
    tp: num(raw.tp),
    initial_sl: num(raw.initial_sl),
    initial_risk: num(raw.initial_risk),
    min_profit: num(raw.min_profit),
    max_profit: num(raw.max_profit),
    tags: raw.tags ?? [],
    screenshots: raw.screenshots ?? [],
    risk_estimated: false,
  };
  // EA je zabeležio SL, ali nije mogao da izračuna rizik (npr. nije imao tick value za simbol):
  // rizik se izvodi iz samog trejda (profit po pomeraju cene), kao kod ručnog unosa
  if (t.initial_risk === null && t.initial_sl !== null && t.status === "closed" && (t.type === "buy" || t.type === "sell")) {
    const r = riskFromInitialSl(t, t.initial_sl);
    // Ako je gubitni trejd zatvoren mnogo dalje od zabeleženog SL-a, taj SL nije početni
    // (pomeren je bliže ulazu), pa bi procena dala besmislen R (npr. -100R) -> ne procenjuj
    const open = t.open_price ?? 0;
    const close = t.close_price ?? 0;
    const lost = t.type === "buy" ? close < open : close > open;
    const slMoved = lost && Math.abs(close - open) > Math.abs(open - t.initial_sl) * MAX_LOSS_VS_SL;
    if ("risk" in r && r.risk > 0 && !slMoved) {
      t.initial_risk = r.risk;
      t.risk_estimated = true;
    }
  }
  return t;
}

export function normalizeBacktest(raw: BacktestTrade): BacktestTrade {
  return {
    ...raw,
    entry_price: Number(raw.entry_price),
    sl_price: Number(raw.sl_price),
    tp_price: num(raw.tp_price),
    tick_size: num(raw.tick_size),
    rr: num(raw.rr),
    risk_pct: num(raw.risk_pct),
    result_r: num(raw.result_r),
    partials: Array.isArray(raw.partials)
      ? raw.partials.map((p) => ({ r: Number(p.r), pct: Number(p.pct) })).filter((p) => Number.isFinite(p.r) && p.pct > 0)
      : [],
    max_r: num(raw.max_r),
    tags: raw.tags ?? [],
    screenshots: raw.screenshots ?? [],
  };
}

export function normalizeAccount(raw: Account): Account {
  return {
    ...raw,
    initial_balance: num(raw.initial_balance),
    max_daily_loss_pct: num(raw.max_daily_loss_pct),
    max_loss_pct: num(raw.max_loss_pct),
    profit_target_pct: num(raw.profit_target_pct),
    balance: num(raw.balance),
    equity: num(raw.equity),
    margin: num(raw.margin),
    free_margin: num(raw.free_margin),
  };
}

export const isPosition =(t: Trade) => t.type === "buy" || t.type === "sell";
export const isClosedPosition = (t: Trade) => isPosition(t) && t.status === "closed";
export const rMultiple = (t: Trade) =>
  t.initial_risk && t.initial_risk > 0 ? t.net_profit / t.initial_risk : null;
