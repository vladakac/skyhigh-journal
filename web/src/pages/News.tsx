import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useData } from "../context/DataContext";
import {
  CURRENCIES, IMPACTS, IMPACT_STYLE, WARN_BEFORE_MS, currenciesForSymbols, fetchCalendar, ffDayUrl,
  type CalendarData, type CalendarEvent, type Impact,
} from "../lib/calendar";
import { localDayKey } from "../lib/format";
import { Card, Empty, btnSecondary } from "../components/ui";

const FILTER_KEY = "tj.news.filters";
const REFRESH_MS = 15 * 60_000;

interface Filters {
  impacts: Impact[];
  currencies: string[] | null; // null = automatski iz tvojih trejdova
  showPast: boolean;
}

function loadFilters(): Filters {
  try {
    const f = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "");
    if (Array.isArray(f.impacts)) return { impacts: f.impacts, currencies: f.currencies ?? null, showPast: !!f.showPast };
  } catch { /* podrazumevano */ }
  return { impacts: ["High", "Medium"], currencies: null, showPast: true };
}

function countdown(ms: number): string {
  if (ms <= 0) return "upravo";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}min`;
  if (h > 0) return `${h}h ${m}min`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("sr-Latn-RS", { hour: "2-digit", minute: "2-digit" });

function dayTitle(key: string): string {
  const today = localDayKey(new Date().toISOString());
  const tomorrow = localDayKey(new Date(Date.now() + 86400_000).toISOString());
  const d = new Date(`${key}T12:00:00`);
  const label = d.toLocaleDateString("sr-Latn-RS", { weekday: "long", day: "numeric", month: "long" });
  if (key === today) return `Danas · ${label}`;
  if (key === tomorrow) return `Sutra · ${label}`;
  return label;
}

function Chip({ active, onClick, className = "", children }: {
  active: boolean; onClick: () => void; className?: string; children: ReactNode;
}) {
  return (
    <button type="button" onClick={onClick}
      className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${active ? className || "border-sky-500 bg-sky-500/20 text-sky-200" : "border-slate-700 text-slate-500"}`}>
      {children}
    </button>
  );
}

function ActualLink({ e }: { e: CalendarEvent }) {
  return (
    <a href={ffDayUrl(e.date)} target="_blank" rel="noreferrer"
      className="text-xs text-sky-400 hover:underline" title="Otvori taj dan na ForexFactory-ju">
      actual ↗
    </a>
  );
}

function EventRow({ e, isNext, past, warn }: { e: CalendarEvent; isNext: boolean; past: boolean; warn: boolean }) {
  const style = IMPACT_STYLE[e.impact] ?? IMPACT_STYLE.Low;
  const highlight = warn
    ? "rounded-lg bg-rose-500/15 ring-1 ring-rose-500/70"
    : isNext ? "rounded-lg bg-sky-500/10 ring-1 ring-sky-500/60" : "";
  return (
    <div className={`flex items-start gap-3 border-b border-slate-800/70 px-2 py-2.5 last:border-0 ${past ? "opacity-60" : ""} ${highlight}`}>
      <div className="w-12 shrink-0 pt-0.5 text-sm tabular-nums text-slate-300">{timeOf(e.date)}</div>
      <div className="flex w-14 shrink-0 items-center gap-1.5 pt-0.5">
        <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} title={style.label} />
        <span className="text-xs font-semibold text-slate-300">{e.country}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className={`text-sm ${e.impact === "High" ? "font-medium text-slate-100" : "text-slate-200"}`}>{e.title}</div>
        {(e.forecast || e.previous || past) && (
          <div className="mt-0.5 flex gap-4 text-xs text-slate-500 md:hidden">
            {e.forecast && <span>Prognoza <b className="text-slate-300">{e.forecast}</b></span>}
            {e.previous && <span>Prethodno <b className="text-slate-300">{e.previous}</b></span>}
            {past && <ActualLink e={e} />}
          </div>
        )}
      </div>
      <div className="hidden w-20 shrink-0 text-right md:block">{past ? <ActualLink e={e} /> : <span className="text-sm text-slate-600">–</span>}</div>
      <div className="hidden w-24 shrink-0 text-right text-sm tabular-nums text-slate-300 md:block">{e.forecast || "–"}</div>
      <div className="hidden w-24 shrink-0 text-right text-sm tabular-nums text-slate-500 md:block">{e.previous || "–"}</div>
    </div>
  );
}

export default function News() {
  const { trades, backtests } = useData();
  const [data, setData] = useState<CalendarData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState<Filters>(loadFilters);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchCalendar());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const refresh = setInterval(load, REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(refresh); clearInterval(tick); };
  }, [load]);

  const update = (patch: Partial<Filters>) => {
    setFilters((f) => {
      const next = { ...f, ...patch };
      localStorage.setItem(FILTER_KEY, JSON.stringify(next));
      return next;
    });
  };

  // valute iz tvojih pravih i backtest trejdova (+ "All" za globalne događaje)
  const autoCurrencies = useMemo(() => {
    const symbols = [...trades.map((t) => t.symbol ?? ""), ...backtests.map((b) => b.symbol)];
    const found = currenciesForSymbols(symbols);
    return found.length ? [...found, "All"] : CURRENCIES;
  }, [trades, backtests]);
  const activeCurrencies = filters.currencies ?? autoCurrencies;

  const visible = useMemo(() => (data?.events ?? []).filter((e) =>
    filters.impacts.includes(e.impact) && activeCurrencies.includes(e.country),
  ), [data, filters.impacts, activeCurrencies]);

  const nextHigh = visible.find((e) => e.impact === "High" && new Date(e.date).getTime() > now - 60_000);
  const nextAny = visible.find((e) => new Date(e.date).getTime() > now - 60_000);

  const days = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of visible) {
      const k = localDayKey(e.date);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(e);
    }
    return [...map.entries()];
  }, [visible]);

  const today = localDayKey(new Date(now).toISOString());
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const msToHigh = nextHigh ? new Date(nextHigh.date).getTime() - now : null;
  const imminent = msToHigh !== null && msToHigh < WARN_BEFORE_MS;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="text-lg font-semibold">Vesti</h1>
        <span className="text-sm text-slate-500">ForexFactory kalendar · ova nedelja</span>
        <button className={`${btnSecondary} ml-auto py-1`} onClick={load} disabled={loading}>{loading ? "..." : "Osveži"}</button>
      </div>

      {error && <div className="rounded-lg bg-rose-950 px-3 py-2 text-sm text-rose-200">Kalendar nije učitan: {error}</div>}

      <Card>
        {nextHigh ? (
          <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${imminent ? "text-rose-200" : ""}`}>
            <div className="text-xs uppercase tracking-wide text-slate-400">Sledeća crvena vest</div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
              <span className="font-semibold">{nextHigh.country}</span>
              <span>{nextHigh.title}</span>
            </div>
            <div className="text-sm text-slate-400">{dayTitle(localDayKey(nextHigh.date)).split(" · ")[0]} u {timeOf(nextHigh.date)}</div>
            <div className={`ml-auto text-2xl font-semibold tabular-nums ${imminent ? "text-rose-400" : "text-slate-100"}`}>
              {countdown(msToHigh!)}
            </div>
          </div>
        ) : (
          <div className="text-sm text-slate-500">Nema više crvenih vesti ove nedelje za izabrane valute.</div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-400">Uticaj</span>
          {IMPACTS.map((i) => (
            <Chip key={i} active={filters.impacts.includes(i)} className={IMPACT_STYLE[i].chip}
              onClick={() => update({ impacts: toggle(filters.impacts, i) })}>{IMPACT_STYLE[i].label}</Chip>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-400">Valute</span>
          {CURRENCIES.map((c) => (
            <Chip key={c} active={activeCurrencies.includes(c)}
              onClick={() => update({ currencies: toggle(activeCurrencies, c) })}>{c === "All" ? "Globalno" : c}</Chip>
          ))}
          {filters.currencies !== null && (
            <button className="ml-1 text-xs text-sky-400 hover:underline" onClick={() => update({ currencies: null })}>
              moje valute
            </button>
          )}
          <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-400">
            <input type="checkbox" checked={filters.showPast} onChange={(e) => update({ showPast: e.target.checked })} />
            prikaži prošle
          </label>
        </div>
        {filters.currencies === null && (
          <p className="mt-2 text-[11px] text-slate-500">Valute su izabrane automatski po simbolima kojima trguješ i koje backtestuješ.</p>
        )}
      </Card>

      <Card>
        <div className="hidden border-b border-slate-800 px-2 pb-2 text-xs text-slate-500 md:flex">
          <div className="w-12">Vreme</div>
          <div className="ml-3 w-14">Valuta</div>
          <div className="ml-3 flex-1">Događaj</div>
          <div className="w-20 text-right">Actual</div>
          <div className="w-24 text-right">Prognoza</div>
          <div className="w-24 text-right">Prethodno</div>
        </div>
        {!data && !error ? <Empty>Učitavanje kalendara...</Empty>
          : days.length === 0 ? <Empty>Nema događaja za izabrane filtere.</Empty>
            : days
              .filter(([k]) => filters.showPast || k >= today)
              .map(([k, events]) => {
                const list = filters.showPast ? events : events.filter((e) => new Date(e.date).getTime() > now - 60_000);
                if (!list.length) return null;
                return (
                  <div key={k} className="mt-3 first:mt-1">
                    <div className={`mb-1 flex items-center px-2 text-xs font-semibold uppercase tracking-wide ${k === today ? "text-sky-400" : "text-slate-400"}`}>
                      <span>{dayTitle(k)}</span>
                      <a href={ffDayUrl(list[0].date)} target="_blank" rel="noreferrer"
                        className="ml-auto font-normal normal-case tracking-normal text-slate-500 hover:text-sky-400">
                        ForexFactory ↗
                      </a>
                    </div>
                    {list.map((e, i) => (
                      <EventRow key={`${e.date}-${e.country}-${e.title}-${i}`} e={e}
                        isNext={e === nextAny} past={new Date(e.date).getTime() < now - 60_000}
                        warn={e.impact === "High" && new Date(e.date).getTime() > now - 60_000 && new Date(e.date).getTime() - now < WARN_BEFORE_MS} />
                    ))}
                  </div>
                );
              })}
      </Card>

      <p className="text-center text-[11px] text-slate-500">
        Izvor: ForexFactory (FairEconomy feed) · osveženo {data ? timeOf(data.fetchedAt) : "–"} · vremena su u tvojoj vremenskoj zoni ·
        stvarne (actual) vrednosti nisu dostupne u besplatnom feedu
      </p>
    </div>
  );
}
