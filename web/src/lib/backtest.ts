import { backtestPct, type BacktestOutcome, type BacktestTrade } from "./types.ts";
import { roundPrice } from "./instrument.ts";

/** R:R iz cena; null ako cene nisu smislene */
export function computeRR(entry: number, sl: number, tp: number | null): number | null {
  const risk = Math.abs(entry - sl);
  if (!tp || !risk || !Number.isFinite(risk)) return null;
  return Math.round((Math.abs(tp - entry) / risk) * 100) / 100;
}

/** Upozorenje ako SL/TP nisu sa prave strane ulaza */
export function priceWarning(direction: "long" | "short", entry: number, sl: number, tp: number | null): string | null {
  if (!entry || !sl) return null;
  if (direction === "long" && sl >= entry) return "Za long, SL mora biti ispod ulaza.";
  if (direction === "short" && sl <= entry) return "Za short, SL mora biti iznad ulaza.";
  if (tp && direction === "long" && tp <= entry) return "Za long, TP mora biti iznad ulaza.";
  if (tp && direction === "short" && tp >= entry) return "Za short, TP mora biti ispod ulaza.";
  return null;
}

export function resultR(outcome: BacktestOutcome | null, rr: number | null, manualR: number | null): number | null {
  switch (outcome) {
    case "tp": return rr;
    case "sl": return -1;
    case "be": return 0;
    case "manual": return manualR;
    default: return null;
  }
}

export interface BtPartial {
  r: number;   // na kom R je deo zatvoren
  pct: number; // koliki % pozicije
}

export interface BtResultPart {
  label: string;
  pct: number;
  r: number;
  contribution: number; // pct/100 * r
}

export interface BtResult {
  /** ukupan ostvaren R; null dok je trejd otvoren */
  total: number | null;
  /** već ostvareno partialima (važi i dok je trejd otvoren) */
  realized: number;
  restPct: number;
  parts: BtResultPart[];
  error: string | null;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Ostvaren R sa partialima: svaki deo doprinosi (procenat pozicije × R na kom je zatvoren).
 * Npr. 50% na 3R + ostatak 50% na 5R = 1,5R + 2,5R = 4R.
 * Ostatak pozicije (100% - partiali) se zatvara po ishodu: TP = R:R, SL = -1, BE = 0, ručno = upisan R.
 */
export function backtestResult(
  partials: BtPartial[], outcome: BacktestOutcome | null, rr: number | null, manualR: number | null,
): BtResult {
  const used = partials.reduce((s, p) => s + p.pct, 0);
  let error: string | null = null;
  if (partials.some((p) => !Number.isFinite(p.r) || !Number.isFinite(p.pct) || p.pct <= 0)) error = "Svaki partial mora imati R i procenat veći od 0.";
  else if (used > 100) error = `Partiali zajedno imaju ${round2(used)}%, a ne smeju preko 100%.`;

  const parts: BtResultPart[] = partials.map((p, i) => ({
    label: `Partial ${i + 1}`, pct: p.pct, r: p.r, contribution: round2((p.pct / 100) * p.r),
  }));
  const realized = round2(parts.reduce((s, p) => s + p.contribution, 0));
  const restPct = Math.max(0, round2(100 - used));
  if (error || outcome === null) return { total: null, realized, restPct, parts, error };

  // ceo trejd zatvoren partialima -> ishod ostatka nije bitan
  if (restPct > 0) {
    const restR = resultR(outcome, rr, manualR);
    if (restR === null) return { total: null, realized, restPct, parts, error: outcome === "tp" ? "Za TP je potreban TP (R:R)." : "Upiši R na kom je zatvoren ostatak." };
    parts.push({ label: "Ostatak", pct: restPct, r: restR, contribution: round2((restPct / 100) * restR) });
  }
  return { total: round2(parts.reduce((s, p) => s + p.contribution, 0)), realized, restPct, parts, error: null };
}

export interface BtStats {
  total: number;
  open: number;
  closed: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number | null;
  totalR: number;
  avgR: number | null;
  totalPct: number;
  avgPlannedRR: number | null;
  avgWinR: number | null;
  profitFactor: number | null;
  maxDrawdownR: number;
  maxLossStreak: number;
  maxWinStreak: number;
  /** prosečan max R (koliko trejdovi najdalje otrče), samo trejdovi sa upisanim max R */
  avgMaxR: number | null;
  maxRCount: number;
}

const byEntry = (a: BacktestTrade, b: BacktestTrade) =>
  (a.entry_time ?? a.created_at).localeCompare(b.entry_time ?? b.created_at);

export function closedBacktests(list: BacktestTrade[]): BacktestTrade[] {
  return list.filter((b) => b.status === "closed" && b.result_r !== null).sort(byEntry);
}

export function computeBtStats(list: BacktestTrade[]): BtStats {
  const closed = closedBacktests(list);
  let wins = 0, losses = 0, be = 0, totalR = 0, totalPct = 0, grossWin = 0, grossLoss = 0;
  let cum = 0, peak = 0, maxDd = 0, streak = 0, maxLoss = 0, maxWin = 0;
  for (const b of closed) {
    const r = b.result_r!;
    totalR += r;
    totalPct += backtestPct(b) ?? 0;
    if (r > 0) { wins++; grossWin += r; streak = streak > 0 ? streak + 1 : 1; maxWin = Math.max(maxWin, streak); }
    else if (r < 0) { losses++; grossLoss -= r; streak = streak < 0 ? streak - 1 : -1; maxLoss = Math.max(maxLoss, -streak); }
    else be++;
    cum += r;
    peak = Math.max(peak, cum);
    maxDd = Math.max(maxDd, peak - cum);
  }
  const planned = list.filter((b) => b.rr !== null);
  const withMax = list.filter((b) => b.max_r !== null);
  const decided = wins + losses;
  return {
    total: list.length,
    open: list.filter((b) => b.status === "open").length,
    closed: closed.length,
    wins, losses, breakeven: be,
    winRate: decided ? wins / decided : null,
    totalR: roundPrice(totalR),
    avgR: closed.length ? totalR / closed.length : null,
    totalPct: roundPrice(totalPct),
    avgPlannedRR: planned.length ? planned.reduce((s, b) => s + b.rr!, 0) / planned.length : null,
    avgWinR: wins ? grossWin / wins : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null,
    maxDrawdownR: roundPrice(maxDd),
    maxLossStreak: maxLoss,
    maxWinStreak: maxWin,
    avgMaxR: withMax.length ? withMax.reduce((s, b) => s + b.max_r!, 0) / withMax.length : null,
    maxRCount: withMax.length,
  };
}

/** Kumulativni R kroz vreme (za grafik) */
export function rCurve(list: BacktestTrade[]) {
  let cum = 0;
  return closedBacktests(list).map((b) => {
    cum += b.result_r!;
    return {
      time: new Date(b.entry_time ?? b.created_at).getTime(),
      value: Math.round(cum * 100) / 100,
      label: b.symbol,
    };
  });
}

export function groupBt(list: BacktestTrade[], key: (b: BacktestTrade) => string | null) {
  const map = new Map<string, BacktestTrade[]>();
  for (const b of list) {
    const k = key(b);
    if (k === null) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(b);
  }
  return [...map.entries()]
    .map(([k, items]) => ({ key: k, stats: computeBtStats(items) }))
    .sort((a, b) => b.stats.totalR - a.stats.totalR);
}

export const fmtRValue = (r: number | null | undefined) =>
  r === null || r === undefined || !Number.isFinite(r) ? "–" : `${r > 0 ? "+" : ""}${(Math.round(r * 100) / 100).toLocaleString("sr-Latn-RS")}R`;
