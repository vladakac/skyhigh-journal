/** Pomoćne funkcije za instrumente i timeframe-ove (forex, indeksi, metali, kripto, akcije...) */

const CURRENCIES = new Set([
  "USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD", "SEK", "NOK", "DKK", "PLN", "HUF",
  "CZK", "TRY", "ZAR", "MXN", "SGD", "HKD", "CNH", "CNY", "ILS", "THB", "RUB",
]);

/** "OANDA:EURGBP" -> { symbol: "EURGBP", exchange: "OANDA" } */
export function splitSymbol(full: string): { symbol: string; exchange: string | null } {
  const i = full.indexOf(":");
  return i === -1
    ? { symbol: full.trim().toUpperCase(), exchange: null }
    : { symbol: full.slice(i + 1).trim().toUpperCase(), exchange: full.slice(0, i).trim().toUpperCase() };
}

/** Veličina pipa za forex parove; null za sve ostalo (zlato, indeksi, kripto, akcije...) */
export function forexPipSize(symbol: string): number | null {
  const s = symbol.toUpperCase().replace(/[^A-Z]/g, "");
  if (s.length !== 6) return null;
  const base = s.slice(0, 3);
  const quote = s.slice(3);
  if (!CURRENCIES.has(base) || !CURRENCIES.has(quote)) return null;
  return quote === "JPY" || quote === "HUF" ? 0.01 : 0.0001;
}

/** Zaokruživanje da se izbegne 0.83784000000001 */
export const roundPrice = (v: number) => Number(v.toPrecision(12));

/** Broj decimala u ceni (za prikaz) */
export function decimalsOf(v: number): number {
  const s = String(roundPrice(v));
  const i = s.indexOf(".");
  return i === -1 ? 0 : s.length - i - 1;
}

export interface Distance {
  price: number;          // razlika u ceni
  pips: number | null;    // samo za forex
  ticks: number | null;   // ako je poznata veličina ticka
}

export function distance(symbol: string, a: number, b: number, tickSize?: number | null): Distance {
  const price = roundPrice(Math.abs(a - b));
  const pip = forexPipSize(symbol);
  return {
    price,
    pips: pip ? Math.round((price / pip) * 10) / 10 : null,
    ticks: tickSize ? Math.round(price / tickSize) : null,
  };
}

/** TradingView interval -> čitljiv format: "15" -> "15m", "60" -> "1h", "240" -> "4h", "D" -> "1D" */
export function normalizeTimeframe(raw: string | null | undefined): string {
  if (!raw) return "";
  const v = String(raw).trim();
  if (/^\d+$/.test(v)) {
    const min = Number(v);
    if (min >= 60 && min % 60 === 0) return `${min / 60}h`;
    return `${min}m`;
  }
  // već čitljiv format: malo m = minut, h = sat, s = sekunda (npr. "15m", "4h")
  const readable = v.match(/^(\d+)\s*(s|m|h|H)$/);
  if (readable) return `${readable[1]}${readable[2].toLowerCase()}`;
  // TradingView format: S = sekunda, D/W = dan/nedelja (bilo koja veličina slova), M = mesec
  const tv = v.match(/^(\d*)\s*(S|D|d|W|w|M)$/);
  if (tv) {
    const n = tv[1] || "1";
    const unit = tv[2];
    if (unit === "S") return `${n}s`;
    return `${n}${unit.toUpperCase()}`;
  }
  return v;
}

/** Za sortiranje timeframe-ova od najmanjeg ka najvećem */
export function timeframeMinutes(tf: string): number {
  const m = normalizeTimeframe(tf).match(/^(\d+)(s|m|h|D|W|M)$/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const n = Number(m[1]);
  const mult: Record<string, number> = { s: 1 / 60, m: 1, h: 60, D: 1440, W: 10080, M: 43200 };
  return n * mult[m[2]];
}

export function sortTimeframes(list: string[]): string[] {
  return [...new Set(list.map(normalizeTimeframe).filter(Boolean))]
    .sort((a, b) => timeframeMinutes(a) - timeframeMinutes(b));
}
