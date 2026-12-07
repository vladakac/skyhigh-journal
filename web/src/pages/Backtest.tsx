import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { useData } from "../context/DataContext";
import { supabase } from "../lib/supabase";
import { backtestResult, computeBtStats, fmtRValue, groupBt, rCurve, type BtStats } from "../lib/backtest";
import { sortTimeframes } from "../lib/instrument";
import { backtestPct, OUTCOME_LABELS, type BacktestOutcome, type BacktestTrade } from "../lib/types";
import { capitalizeFirst, fmtDateTime, fmtNum, fmtPct, localDayKey, trejdova } from "../lib/format";
import { WEEKDAYS } from "../lib/stats";
import { Badge, Card, Empty, Kpi, btnPrimary, btnSecondary, inputClass } from "../components/ui";
import EquityChart from "../components/EquityChart";

const rClass = (r: number | null | undefined) =>
  r === null || r === undefined || r === 0 ? "text-slate-300" : r > 0 ? "text-emerald-400" : "text-rose-400";

function BtRow({ b, strategyName, onQuick }: {
  b: BacktestTrade; strategyName?: string; onQuick: (b: BacktestTrade, o: BacktestOutcome) => void;
}) {
  const pct = backtestPct(b);
  return (
    <div className="flex items-center gap-3 border-b border-slate-800/70 px-1 py-2.5 last:border-0 hover:bg-slate-800/40">
      <Link to={`/backtest/${b.id}`} className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{b.symbol}</span>
          <Badge tone={b.direction === "long" ? "blue" : "amber"}>{b.direction.toUpperCase()}</Badge>
          {b.timeframe && <span className="text-xs text-slate-400">{b.timeframe}</span>}
          {b.rr !== null && <span className="text-xs text-slate-500">1:{fmtNum(b.rr)}</span>}
          {b.outcome ? <Badge tone={b.outcome === "tp" ? "green" : b.outcome === "sl" ? "red" : "slate"}>{OUTCOME_LABELS[b.outcome]}</Badge>
            : <Badge tone="amber">otvoren</Badge>}
          {b.partials.length > 0 && <span className="text-xs text-sky-300" title={b.partials.map((p) => `${p.pct}% na ${p.r}R`).join(", ")}>{b.partials.length}× partial</span>}
          {b.max_r !== null && <span className="text-xs text-slate-500" title="Koliko je trejd najdalje otišao">max {fmtNum(b.max_r)}R</span>}
          {b.screenshots.length > 0 && <span className="text-xs text-slate-500" title="Ima slike">🖼</span>}
        </div>
        <div className="mt-0.5 truncate text-xs text-slate-500">
          {fmtDateTime(b.entry_time)}{strategyName ? ` · ${strategyName}` : ""}{b.entry_reason ? ` · ${b.entry_reason}` : ""}
        </div>
        <div className="text-[11px] text-slate-600">
          uneto {new Date(b.created_at).toLocaleTimeString("sr-Latn-RS", { hour: "2-digit", minute: "2-digit" })}
        </div>
      </Link>
      {b.status === "open" ? (
        <div className="flex gap-1">
          {(["tp", "sl", "be"] as const).map((o) => (
            <button key={o} onClick={() => onQuick(b, o)}
              className={`rounded-md border px-2 py-1 text-xs ${o === "tp" ? "border-emerald-700 text-emerald-300" : o === "sl" ? "border-rose-700 text-rose-300" : "border-slate-700 text-slate-300"}`}>
              {OUTCOME_LABELS[o]}
            </button>
          ))}
        </div>
      ) : (
        <div className="text-right">
          <div className={`font-semibold tabular-nums ${rClass(b.result_r)}`}>{fmtRValue(b.result_r)}</div>
          {pct !== null && <div className="text-xs tabular-nums text-slate-500">{pct > 0 ? "+" : ""}{fmtNum(pct, 2)}%</div>}
        </div>
      )}
    </div>
  );
}

/** Grupisanje po danu kada je trejd unet u bazu (backtestovan), najnoviji dan prvi */
function groupByEntryDay(list: BacktestTrade[]): [string, BacktestTrade[]][] {
  const map = new Map<string, BacktestTrade[]>();
  for (const b of [...list].sort((a, c) => c.created_at.localeCompare(a.created_at))) {
    const k = localDayKey(b.created_at);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(b);
  }
  return [...map.entries()];
}

function DayGroup({ day, items, children }: { day: string; items: BacktestTrade[]; children: ReactNode }) {
  const s = computeBtStats(items);
  const today = localDayKey(new Date().toISOString());
  const label = new Date(`${day}T12:00:00`).toLocaleDateString("sr-Latn-RS", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="mt-4 first:mt-0">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-lg bg-slate-800/50 px-2 py-1.5">
        <span className={`text-sm font-semibold ${day === today ? "text-sky-300" : "text-slate-200"}`}>
          {day === today ? `Danas · ${label}` : capitalizeFirst(label)}
        </span>
        <span className="text-xs text-slate-400">
          {trejdova(items.length)} · {s.wins}W / {s.losses}L / {s.breakeven}BE
          {s.open ? ` · ${s.open} otvoren(ih)` : ""}
        </span>
        <span className="ml-auto text-sm font-semibold tabular-nums">
          <span className={rClass(s.totalR)}>{fmtRValue(s.totalR)}</span>
          <span className="ml-2 text-xs font-normal text-slate-400">{s.totalPct > 0 ? "+" : ""}{fmtNum(s.totalPct, 2)}%</span>
          {s.winRate !== null && <span className="ml-2 text-xs font-normal text-slate-400">WR {fmtPct(s.winRate, 0)}</span>}
        </span>
      </div>
      {children}
    </div>
  );
}

function StatsKpis({ s }: { s: BtStats }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
      <Kpi label="Ukupno R" value={fmtRValue(s.totalR)} className={rClass(s.totalR)} sub={`${s.totalPct > 0 ? "+" : ""}${fmtNum(s.totalPct, 2)}% naloga`} />
      <Kpi label="Win rate" value={fmtPct(s.winRate)} sub={`${s.wins}W / ${s.losses}L / ${s.breakeven}BE`} />
      <Kpi label="Prosečan R po trejdu" value={fmtRValue(s.avgR)} className={rClass(s.avgR)} />
      <Kpi label="Profit factor" value={s.profitFactor === Infinity ? "∞" : fmtNum(s.profitFactor)} />
      <Kpi label="Trejdova" value={s.closed} sub={s.open ? `+ ${s.open} otvorenih` : undefined} />
      <Kpi label="Planiran R:R (prosek)" value={s.avgPlannedRR !== null ? `1:${fmtNum(s.avgPlannedRR)}` : "–"} />
      <Kpi label="Prosečan dobitak" value={fmtRValue(s.avgWinR)} className="text-emerald-400" />
      <Kpi label="Max drawdown" value={s.maxDrawdownR ? `-${fmtNum(s.maxDrawdownR)}R` : "0R"} />
      <Kpi label="Najduži niz gubitaka" value={s.maxLossStreak} />
      <Kpi label="Najduži niz dobitaka" value={s.maxWinStreak} />
      <Kpi label="Prosečan max R" value={s.avgMaxR !== null ? `${fmtNum(s.avgMaxR)}R` : "–"}
        sub={s.avgMaxR !== null ? `koliko trejdovi otrče · ${s.maxRCount} trejd.` : "upiši Max R u trejdovima"} />
    </div>
  );
}

function GroupTable({ title, rows }: { title: string; rows: { key: string; stats: BtStats }[] }) {
  return (
    <Card title={title}>
      {rows.length === 0 ? <Empty>Nema zatvorenih trejdova.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400">
              <tr className="text-left">
                <th className="py-1.5 font-normal"></th>
                <th className="py-1.5 text-right font-normal">Trejd.</th>
                <th className="py-1.5 text-right font-normal">Win %</th>
                <th className="py-1.5 text-right font-normal">Avg R</th>
                <th className="py-1.5 text-right font-normal">Ukupno</th>
                <th className="py-1.5 text-right font-normal">%</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map(({ key, stats }) => (
                <tr key={key} className="border-t border-slate-800/70">
                  <td className="max-w-44 truncate py-1.5">{key}</td>
                  <td className="py-1.5 text-right">{stats.closed}</td>
                  <td className="py-1.5 text-right">{fmtPct(stats.winRate, 0)}</td>
                  <td className="py-1.5 text-right">{fmtRValue(stats.avgR)}</td>
                  <td className={`py-1.5 text-right ${rClass(stats.totalR)}`}>{fmtRValue(stats.totalR)}</td>
                  <td className="py-1.5 text-right text-slate-400">{fmtNum(stats.totalPct, 2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function Backtest() {
  const { backtests, strategies, patchBacktest, ready } = useData();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "stats" ? "stats" : "list";

  const [strategy, setStrategy] = useState("");
  const [symbol, setSymbol] = useState("");
  const [timeframe, setTimeframe] = useState("");
  const [status, setStatus] = useState<"all" | "open" | "closed">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(100);

  const strategyName = useMemo(() => new Map(strategies.map((s) => [s.id, s.name])), [strategies]);
  const symbols = useMemo(() => [...new Set(backtests.map((b) => b.symbol))].sort(), [backtests]);
  const tfs = useMemo(() => sortTimeframes(backtests.map((b) => b.timeframe ?? "")), [backtests]);

  const filtered = useMemo(() => {
    const fromTs = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const toTs = to ? new Date(`${to}T23:59:59`).getTime() : null;
    return backtests
      .filter((b) => !strategy || (strategy === "none" ? !b.strategy_id : b.strategy_id === strategy))
      .filter((b) => !symbol || b.symbol === symbol)
      .filter((b) => !timeframe || b.timeframe === timeframe)
      .filter((b) => status === "all" || b.status === status)
      .filter((b) => {
        const ts = new Date(b.entry_time ?? b.created_at).getTime();
        return (fromTs === null || ts >= fromTs) && (toTs === null || ts <= toTs);
      })
      .sort((a, b) => (b.entry_time ?? b.created_at).localeCompare(a.entry_time ?? a.created_at));
  }, [backtests, strategy, symbol, timeframe, status, from, to]);

  const stats = useMemo(() => computeBtStats(filtered), [filtered]);
  const curve = useMemo(() => rCurve(filtered), [filtered]);
  const byStrategy = useMemo(() => groupBt(filtered, (b) => (b.strategy_id ? strategyName.get(b.strategy_id) ?? "?" : "(bez strategije)")), [filtered, strategyName]);
  const bySymbol = useMemo(() => groupBt(filtered, (b) => b.symbol), [filtered]);
  const byTf = useMemo(() => groupBt(filtered, (b) => b.timeframe), [filtered]);
  const byDir = useMemo(() => groupBt(filtered, (b) => (b.direction === "long" ? "Long" : "Short")), [filtered]);
  const byDay = useMemo(() => groupBt(filtered, (b) => (b.entry_time ? WEEKDAYS[new Date(b.entry_time).getDay()] : null)), [filtered]);
  const byPartial = useMemo(() => groupBt(filtered, (b) => (b.partials.length ? "Sa partialom" : "Bez partiala")), [filtered]);

  async function quickOutcome(b: BacktestTrade, o: BacktestOutcome) {
    const res = backtestResult(b.partials, o, b.rr, null);
    if (res.total === null) return alert(res.error ?? "Rezultat ne može da se izračuna.");
    const r = res.total;
    const { data, error } = await supabase.from("backtest_trades")
      .update({ status: "closed", outcome: o, result_r: r, updated_at: new Date().toISOString() })
      .eq("id", b.id).select().single();
    if (error) return alert(`Greška: ${error.message}`);
    patchBacktest(data as BacktestTrade);
  }

  const anyFilter = strategy || symbol || timeframe || status !== "all" || from || to;
  const tabClass = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm ${active ? "bg-slate-800 text-white" : "text-slate-400 hover:text-white"}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-lg font-semibold">Backtest</h1>
        <button className={tabClass(tab === "list")} onClick={() => setParams({})}>Trejdovi</button>
        <button className={tabClass(tab === "stats")} onClick={() => setParams({ tab: "stats" })}>Statistika</button>
        <div className="ml-auto flex gap-2">
          <Link to="/backtest/settings" className={btnSecondary}>Podešavanja</Link>
          <Link to="/backtest/new" className={btnPrimary}>+ Novi</Link>
        </div>
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <select className={inputClass} value={strategy} onChange={(e) => setStrategy(e.target.value)}>
            <option value="">Sve strategije</option>
            <option value="none">(bez strategije)</option>
            {strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select className={inputClass} value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            <option value="">Svi simboli</option>
            {symbols.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className={inputClass} value={timeframe} onChange={(e) => setTimeframe(e.target.value)}>
            <option value="">Svi timeframe-ovi</option>
            {tfs.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">Svi</option>
            <option value="open">Otvoreni</option>
            <option value="closed">Zatvoreni</option>
          </select>
          <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} title="Od (datum ulaza)" />
          <input type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} title="Do (datum ulaza)" />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="text-slate-400">{trejdova(filtered.length)}</span>
          <span className={rClass(stats.totalR)}>{fmtRValue(stats.totalR)}</span>
          <span className="text-slate-400">Win rate {fmtPct(stats.winRate)}</span>
          {anyFilter && (
            <button className={`${btnSecondary} ml-auto py-1`} onClick={() => {
              setStrategy(""); setSymbol(""); setTimeframe(""); setStatus("all"); setFrom(""); setTo("");
            }}>Poništi filtere</button>
          )}
        </div>
      </Card>

      {tab === "list" ? (
        <Card>
          {!ready ? <Empty>Učitavanje...</Empty> : backtests.length === 0 ? (
            <Empty>Još nema backtest trejdova. <Link to="/backtest/new" className="text-sky-400 underline">Dodaj prvi</Link>.</Empty>
          ) : filtered.length === 0 ? <Empty>Nema trejdova za izabrane filtere.</Empty> : (
            <>
              {groupByEntryDay(filtered.slice(0, limit)).map(([day, items]) => (
                <DayGroup key={day} day={day} items={items}>
                  {items.map((b) => (
                    <BtRow key={b.id} b={b} strategyName={b.strategy_id ? strategyName.get(b.strategy_id) : undefined} onQuick={quickOutcome} />
                  ))}
                </DayGroup>
              ))}
              {filtered.length > limit && (
                <button className={`${btnSecondary} mt-3 w-full`} onClick={() => setLimit(limit + 100)}>
                  Prikaži još ({filtered.length - limit})
                </button>
              )}
            </>
          )}
        </Card>
      ) : (
        <div className="space-y-4">
          <StatsKpis s={stats} />
          <Card title="Kumulativni R">
            <EquityChart points={curve} currency="R" />
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <GroupTable title="Po strategiji" rows={byStrategy} />
            <GroupTable title="Po simbolu" rows={bySymbol} />
            <GroupTable title="Po timeframe-u" rows={byTf} />
            <GroupTable title="Long / Short" rows={byDir} />
            <GroupTable title="Po danu u nedelji (ulaz)" rows={byDay} />
            <GroupTable title="Sa partialom / bez" rows={byPartial} />
          </div>
        </div>
      )}
    </div>
  );
}
