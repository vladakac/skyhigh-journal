import { supabase } from "./supabase";

export type Impact = "High" | "Medium" | "Low" | "Holiday";

export interface CalendarEvent {
  title: string;
  country: string; // valuta: USD, EUR, ... ili "All"
  date: string;    // ISO sa offsetom (ET)
  impact: Impact;
  forecast: string;
  previous: string;
}

export interface CalendarData {
  fetchedAt: string;
  events: CalendarEvent[];
}

export const IMPACTS: Impact[] = ["High", "Medium", "Low", "Holiday"];
export const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD", "CNY", "All"];

export const IMPACT_STYLE: Record<Impact, { dot: string; chip: string; label: string }> = {
  High: { dot: "bg-rose-500", chip: "border-rose-600 bg-rose-500/20 text-rose-200", label: "High" },
  Medium: { dot: "bg-orange-400", chip: "border-orange-500 bg-orange-400/20 text-orange-200", label: "Medium" },
  Low: { dot: "bg-yellow-300", chip: "border-yellow-500 bg-yellow-300/20 text-yellow-100", label: "Low" },
  Holiday: { dot: "bg-slate-400", chip: "border-slate-500 bg-slate-400/20 text-slate-200", label: "Praznik" },
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Link na dan u ForexFactory kalendaru (tamo se vidi actual).
 * Datum se uzima iz feeda, koji je u njujorškom vremenu kao i ForexFactory, pa dan odgovara.
 */
export function ffDayUrl(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return `https://www.forexfactory.com/calendar?day=${MONTHS[m - 1]}${d}.${y}`;
}

/** Koliko pre crvene vesti se upozorava (crveno odbrojavanje i crveni red u listi) */
export const WARN_BEFORE_MS = 90 * 60_000;

export async function fetchCalendar(): Promise<CalendarData> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch("/api/calendar", { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  const events = (body.events as CalendarEvent[])
    .filter((e) => e && e.date && e.title)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return { fetchedAt: body.fetchedAt, events };
}

/** Indeksi, metali, nafta i kripto -> valuta čije vesti ih pomeraju */
const SYMBOL_CURRENCY: [RegExp, string][] = [
  [/^(US30|US100|US500|US2000|NAS|SPX|SP500|DJI|DOW|NDX|USTEC|USOIL|WTI|XTI|UKOIL|BRENT|XBR)/, "USD"],
  [/^(GER|DE40|DE30|DAX|EU50|STOXX|FRA40|ESP35|ITA40)/, "EUR"],
  [/^(UK100|FTSE)/, "GBP"],
  [/^(JP225|JPN225|NIK)/, "JPY"],
  [/^(AUS200|ASX)/, "AUD"],
  [/^(HK50|CHINA50|CN50)/, "CNY"],
];
const CODES = new Set(CURRENCIES.filter((c) => c !== "All"));

/** Valute relevantne za simbole kojima trguješ (forex parovi, XAUUSD, BTCUSD, indeksi...) */
export function currenciesForSymbols(symbols: string[]): string[] {
  const out = new Set<string>();
  for (const raw of symbols) {
    const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
    for (const [re, cur] of SYMBOL_CURRENCY) if (re.test(s)) out.add(cur);
    for (let i = 0; i + 3 <= s.length; i += 3) {
      const code = s.slice(i, i + 3);
      if (CODES.has(code)) out.add(code);
    }
  }
  return CURRENCIES.filter((c) => out.has(c));
}
