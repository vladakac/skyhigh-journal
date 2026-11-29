/**
 * Čita TradingView Long/Short Position alat iz clipboard-a.
 *
 * Kad u TradingView-u (desktop ili browser) selektuješ alat i pritisneš Ctrl+C,
 * u clipboard se pored teksta "long position" upiše i HTML sa atributom
 * data-tradingview-clip, koji sadrži JSON alata: simbol, interval, ulaz,
 * vreme ulaza, SL/TP u tickovima, rizik...
 * Ne zavisi od jezika TradingView-a.
 */
import { normalizeTimeframe, roundPrice, splitSymbol, decimalsOf } from "./instrument.ts";

export interface TvPosition {
  direction: "long" | "short";
  symbol: string;
  exchange: string | null;
  timeframe: string;
  entryTime: Date | null;
  entryPrice: number;
  slPrice: number;
  tpPrice: number;
  tickSize: number;
  slTicks: number;
  tpTicks: number;
  rr: number;
  riskPct: number | null;
  raw: unknown;
}

interface ClipPoint { time_t?: number; price?: number; interval?: string }
interface ClipState {
  symbol?: string; interval?: string; stopLevel?: number; profitLevel?: number;
  risk?: number; riskDisplayMode?: string; accountSize?: number; qty?: number;
  entryPointCurrencyRate?: number;
}
interface ClipSource { type?: string; state?: ClipState; points?: ClipPoint[] }
interface ClipData { sources?: { type?: string; source?: ClipSource }[] }

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Izvlači JSON iz HTML-a u clipboard-u; null ako to nije TradingView crtež */
export function extractClip(html: string): ClipData | null {
  const m = html.match(/data-tradingview-clip\s*=\s*"([^"]*)"/) ?? html.match(/data-tradingview-clip\s*=\s*'([^']*)'/);
  if (!m) return null;
  try {
    return JSON.parse(decodeEntities(m[1])) as ClipData;
  } catch {
    return null;
  }
}

/** Zaokružuje izvedenu veličinu ticka na "lepu" vrednost (0.00001, 0.25, 0.5, 1...) */
function snapTick(t: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(t)));
  for (const m of [1, 2, 2.5, 5, 10]) {
    const nice = m * p;
    if (Math.abs(t / nice - 1) < 0.02) return roundPrice(nice);
  }
  return roundPrice(t);
}

/**
 * Veličina ticka nije direktno u podacima, pa se izvodi:
 * 1) iz rizika i količine: qty = iznos rizika / (stopLevel * tick * kurs)
 * 2) rezervno iz broja decimala ulazne cene
 */
function deriveTickSize(state: ClipState, entryPrice: number): number {
  const { accountSize, risk, riskDisplayMode, qty, stopLevel } = state;
  const rate = state.entryPointCurrencyRate || 1;
  if (accountSize && risk && qty && stopLevel) {
    const riskAmount = riskDisplayMode === "percents" ? (accountSize * risk) / 100 : risk;
    const t = riskAmount / (stopLevel * qty * rate);
    if (Number.isFinite(t) && t > 0) return snapTick(t);
  }
  return Math.pow(10, -Math.max(decimalsOf(entryPrice), 0));
}

export function parseTvPosition(html: string): TvPosition | null {
  const clip = extractClip(html);
  const src = clip?.sources?.find((s) => /RiskReward(Long|Short)/.test(s.source?.type ?? ""))?.source;
  if (!src?.state || !src.points?.length) return null;

  const direction = /Short/.test(src.type ?? "") ? "short" : "long";
  const st = src.state;
  const entryPrice = src.points[0].price;
  const slTicks = st.stopLevel;
  const tpTicks = st.profitLevel;
  if (typeof entryPrice !== "number" || !slTicks || !tpTicks) return null;

  const tickSize = deriveTickSize(st, entryPrice);
  const sign = direction === "long" ? 1 : -1;
  const { symbol, exchange } = splitSymbol(st.symbol ?? "");
  const t = src.points[0].time_t;

  return {
    direction,
    symbol,
    exchange,
    timeframe: normalizeTimeframe(st.interval ?? src.points[0].interval),
    entryTime: t ? new Date(t * 1000) : null,
    entryPrice,
    slPrice: roundPrice(entryPrice - sign * slTicks * tickSize),
    tpPrice: roundPrice(entryPrice + sign * tpTicks * tickSize),
    tickSize,
    slTicks,
    tpTicks,
    rr: Math.round((tpTicks / slTicks) * 100) / 100,
    riskPct: st.riskDisplayMode === "percents" && st.risk ? st.risk : null,
    raw: clip,
  };
}
