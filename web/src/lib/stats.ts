import { isClosedPosition, rMultiple, type Trade } from "./types";

export interface Stats {
  count: number;
  wins: number;
  losses: number;
  winRate: number | null;
  net: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  expectancy: number | null;
  largestWin: number | null;
  largestLoss: number | null;
  maxDrawdown: number;
  avgR: number | null;
  totalR: number | null;
  /** koliko zatvorenih trejdova ima poznat početni rizik (R) */
  rCount: number;
  avgDurationMin: number | null;
  maxWinStreak: number;
  maxLossStreak: number;
}

export function closedSorted(trades: Trade[]): Trade[] {
  return trades
    .filter(isClosedPosition)
    .sort((a, b) => (a.close_time ?? "").localeCompare(b.close_time ?? ""));
}

export function computeStats(trades: Trade[]): Stats {
  const list = closedSorted(trades);
  let wins = 0, losses = 0, grossProfit = 0, grossLoss = 0;
  let largestWin: number | null = null, largestLoss: number | null = null;
  let cum = 0, peak = 0, maxDd = 0;
  let rSum = 0, rCount = 0, durSum = 0, durCount = 0;
  let streak = 0, maxWinStreak = 0, maxLossStreak = 0;

  for (const t of list) {
    const p = t.net_profit;
    if (p > 0) {
      wins++; grossProfit += p;
      largestWin = Math.max(largestWin ?? p, p);
      streak = streak > 0 ? streak + 1 : 1;
      maxWinStreak = Math.max(maxWinStreak, streak);
    } else if (p < 0) {
      losses++; grossLoss += -p;
      largestLoss = Math.min(largestLoss ?? p, p);
      streak = streak < 0 ? streak - 1 : -1;
      maxLossStreak = Math.max(maxLossStreak, -streak);
    }
    cum += p;
    peak = Math.max(peak, cum);
    maxDd = Math.max(maxDd, peak - cum);
    const r = rMultiple(t);
    if (r !== null) { rSum += r; rCount++; }
    if (t.open_time && t.close_time) {
      durSum += (new Date(t.close_time).getTime() - new Date(t.open_time).getTime()) / 60000;
      durCount++;
    }
  }

  const count = list.length;
  const decided = wins + losses;
  return {
    count, wins, losses,
    winRate: decided ? wins / decided : null,
    net: grossProfit - grossLoss,
    grossProfit, grossLoss,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null,
    avgWin: wins ? grossProfit / wins : null,
    avgLoss: losses ? -grossLoss / losses : null,
    expectancy: count ? (grossProfit - grossLoss) / count : null,
    largestWin, largestLoss,
    maxDrawdown: maxDd,
    avgR: rCount ? rSum / rCount : null,
    totalR: rCount ? rSum : null,
    rCount,
    avgDurationMin: durCount ? durSum / durCount : null,
    maxWinStreak, maxLossStreak,
  };
}

export interface GroupRow {
  key: string;
  stats: Stats;
}

export function groupStats(trades: Trade[], keyFn: (t: Trade) => string | string[] | null): GroupRow[] {
  const groups = new Map<string, Trade[]>();
  for (const t of closedSorted(trades)) {
    const k = keyFn(t);
    const keys = Array.isArray(k) ? k : k === null ? [] : [k];
    for (const key of keys) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(t);
    }
  }
  return [...groups.entries()]
    .map(([key, list]) => ({ key, stats: computeStats(list) }))
    .sort((a, b) => b.stats.net - a.stats.net);
}

export interface CurvePoint {
  time: number;
  value: number;
  label: string;
}

/** Kriva: kumulativni P&L zatvorenih trejdova (plus početni balans ako je zadat) */
export function equityCurve(trades: Trade[], start = 0): CurvePoint[] {
  let cum = start;
  const points: CurvePoint[] = [];
  for (const t of closedSorted(trades)) {
    cum += t.net_profit;
    points.push({ time: new Date(t.close_time!).getTime(), value: Math.round(cum * 100) / 100, label: t.symbol ?? "" });
  }
  return points;
}

export const WEEKDAYS = ["Ned", "Pon", "Uto", "Sre", "Čet", "Pet", "Sub"];
