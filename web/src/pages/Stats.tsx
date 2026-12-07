import { useMemo } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useData, useDisplayCurrency } from "../context/DataContext";
import { computeStats, groupStats, WEEKDAYS, type GroupRow } from "../lib/stats";
import { fmtMoney, fmtNum, fmtPct, fmtR, fmtSigned, pnlClass } from "../lib/format";
import { Card, Empty, Kpi } from "../components/ui";

function GroupTable({ rows, currency }: { rows: GroupRow[]; currency: string | null }) {
  if (!rows.length) return <Empty>Nema podataka.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-slate-400">
          <tr className="text-left">
            <th className="py-1.5 font-normal"></th>
            <th className="py-1.5 text-right font-normal">Trejd.</th>
            <th className="py-1.5 text-right font-normal">Win %</th>
            <th className="py-1.5 text-right font-normal">PF</th>
            <th className="py-1.5 text-right font-normal">Avg R</th>
            <th className="py-1.5 text-right font-normal">Neto</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(({ key, stats }) => (
            <tr key={key} className="border-t border-slate-800/70">
              <td className="max-w-40 truncate py-1.5">{key}</td>
              <td className="py-1.5 text-right">{stats.count}</td>
              <td className="py-1.5 text-right">{fmtPct(stats.winRate, 0)}</td>
              <td className="py-1.5 text-right">{stats.profitFactor === Infinity ? "∞" : fmtNum(stats.profitFactor)}</td>
              <td className="py-1.5 text-right">{fmtR(stats.avgR)}</td>
              <td className={`py-1.5 text-right ${pnlClass(stats.net)}`}>{fmtMoney(stats.net, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PnlBars({ rows, currency }: { rows: { key: string; net: number; count: number }[]; currency: string | null }) {
  return (
    <div style={{ height: 200 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
          <XAxis dataKey="key" stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} interval={0} />
          <YAxis stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} width={56} />
          <Tooltip cursor={{ fill: "#1e293b" }}
            contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
            formatter={(v, _n, item) => [`${fmtMoney(Number(v), currency)} (${(item.payload as { count: number }).count} trejd.)`, "Neto"]} />
          <Bar dataKey="net" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {rows.map((r) => <Cell key={r.key} fill={r.net >= 0 ? "#34d399" : "#fb7185"} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function Stats() {
  const { visibleTrades, strategies } = useData();
  const currency = useDisplayCurrency();
  const s = useMemo(() => computeStats(visibleTrades), [visibleTrades]);
  const maxRs = useMemo(() => visibleTrades.filter((t) => t.status === "closed" && t.max_r).map((t) => t.max_r!), [visibleTrades]);
  const avgMaxR = maxRs.length ? maxRs.reduce((a, b) => a + b, 0) / maxRs.length : null;
  const byPartial = useMemo(() => groupStats(visibleTrades, (t) => (t.legs ? "Sa partialom" : "Bez partiala")), [visibleTrades]);

  const bySymbol = useMemo(() => groupStats(visibleTrades, (t) => t.symbol), [visibleTrades]);
  const byDirection = useMemo(() => groupStats(visibleTrades, (t) => (t.type === "buy" ? "Long" : "Short")), [visibleTrades]);
  const byStrategy = useMemo(() => {
    const names = new Map(strategies.map((x) => [x.id, x.name]));
    return groupStats(visibleTrades, (t) => (t.strategy_id ? names.get(t.strategy_id) ?? "?" : "(bez strategije)"));
  }, [visibleTrades, strategies]);
  const bySetup = useMemo(() => groupStats(visibleTrades, (t) => t.setup ?? "(bez setupa)"), [visibleTrades]);
  const byTag = useMemo(() => groupStats(visibleTrades, (t) => t.tags), [visibleTrades]);

  const byWeekday = useMemo(() => {
    const rows = groupStats(visibleTrades, (t) => String(new Date(t.open_time!).getDay()));
    return [1, 2, 3, 4, 5, 6, 0]
      .map((d) => rows.find((r) => r.key === String(d)))
      .filter((r): r is GroupRow => Boolean(r))
      .map((r) => ({ key: WEEKDAYS[Number(r.key)], net: Math.round(r.stats.net * 100) / 100, count: r.stats.count }));
  }, [visibleTrades]);

  const byHour = useMemo(() => {
    const rows = groupStats(visibleTrades, (t) => String(new Date(t.open_time!).getHours()));
    return rows
      .sort((a, b) => Number(a.key) - Number(b.key))
      .map((r) => ({ key: `${r.key}h`, net: Math.round(r.stats.net * 100) / 100, count: r.stats.count }));
  }, [visibleTrades]);

  if (s.count === 0) return <Card><Empty>Nema zatvorenih trejdova za statistiku.</Empty></Card>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Neto P&L" value={fmtSigned(s.net, currency)} className={pnlClass(s.net)} />
        <Kpi label="Bruto profit / gubitak" value={fmtMoney(s.grossProfit, currency)} sub={`− ${fmtMoney(s.grossLoss, currency)}`} />
        <Kpi label="Prosečan dobitak" value={fmtMoney(s.avgWin, currency)} className="text-emerald-400" />
        <Kpi label="Prosečan gubitak" value={fmtMoney(s.avgLoss, currency)} className="text-rose-400" />
        <Kpi label="Najveći dobitak" value={fmtMoney(s.largestWin, currency)} />
        <Kpi label="Najveći gubitak" value={fmtMoney(s.largestLoss, currency)} />
        <Kpi label="Niz dobitnih / gubitnih" value={`${s.maxWinStreak} / ${s.maxLossStreak}`} />
        <Kpi label="Prosečan max R" value={avgMaxR !== null ? `${fmtNum(avgMaxR)}R` : "–"}
          sub={avgMaxR !== null ? `koliko trejdovi otrče · ${maxRs.length} trejd.` : "samo trejdovi koje je EA pratio dok su bili otvoreni"} />
        <Kpi label="Prosečno trajanje"
          value={s.avgDurationMin === null ? "–" : s.avgDurationMin < 60 ? `${Math.round(s.avgDurationMin)} min` : `${fmtNum(s.avgDurationMin / 60, 1)} h`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Po danu u nedelji (otvaranje)"><PnlBars rows={byWeekday} currency={currency} /></Card>
        <Card title="Po satu otvaranja (lokalno vreme)"><PnlBars rows={byHour} currency={currency} /></Card>
        <Card title="Po simbolu"><GroupTable rows={bySymbol} currency={currency} /></Card>
        <Card title="Long / Short"><GroupTable rows={byDirection} currency={currency} /></Card>
        <Card title="Po strategiji"><GroupTable rows={byStrategy} currency={currency} /></Card>
        <Card title="Sa partialom / bez"><GroupTable rows={byPartial} currency={currency} /></Card>
        <Card title="Po setupu"><GroupTable rows={bySetup} currency={currency} /></Card>
        <Card title="Po tagu"><GroupTable rows={byTag} currency={currency} /></Card>
      </div>
    </div>
  );
}
