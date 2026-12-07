import { useMemo } from "react";
import { Link } from "react-router";
import { useData, useDisplayCurrency } from "../context/DataContext";
import { computeStats, equityCurve, type CurvePoint } from "../lib/stats";
import { fmtMoney, fmtNum, fmtPct, fmtR, fmtSigned, pnlClass } from "../lib/format";
import { isPosition, type Trade } from "../lib/types";
import { Card, Empty, Kpi } from "../components/ui";
import EquityChart from "../components/EquityChart";
import PnlCalendar from "../components/PnlCalendar";
import RulesCard from "../components/RulesCard";
import TradeRow from "../components/TradeRow";

/** Balans kroz vreme za jedan nalog: depoziti + zatvoreni trejdovi */
function balanceCurve(trades: Trade[]): CurvePoint[] {
  let cum = 0;
  return trades
    .filter((t) => t.status === "closed" && (t.close_time || t.open_time))
    .map((t) => ({ t, time: new Date((t.close_time ?? t.open_time)!).getTime() }))
    .sort((a, b) => a.time - b.time)
    .map(({ t, time }) => {
      cum += t.net_profit;
      return { time, value: Math.round(cum * 100) / 100, label: t.symbol ?? "" };
    });
}

export default function Dashboard() {
  const { accounts, visibleAccounts, visibleTrades, visibleLegs, selectedAccountId, loading } = useData();
  const currency = useDisplayCurrency();
  const stats = useMemo(() => computeStats(visibleTrades), [visibleTrades]);
  const single = selectedAccountId !== "all";
  const curve = useMemo(
    () => (single ? balanceCurve(visibleTrades) : equityCurve(visibleTrades)),
    [visibleTrades, single],
  );
  const open = visibleTrades.filter((t) => t.status === "open" && isPosition(t));
  const floating = open.reduce((s, t) => s + t.net_profit, 0);
  const recent = useMemo(
    () => visibleTrades
      .filter((t) => t.status === "closed" && isPosition(t))
      .sort((a, b) => (b.close_time ?? "").localeCompare(a.close_time ?? ""))
      .slice(0, 8),
    [visibleTrades],
  );
  const accountById = new Map(accounts.map((a) => [a.id, a]));

  if (!loading && accounts.length === 0) {
    return (
      <Card>
        <Empty>
          Još nemaš nalog. <Link to="/accounts" className="text-sky-400 underline">Dodaj prvi nalog</Link> i
          poveži MT4 preko EA-a.
        </Empty>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Neto P&L" value={fmtSigned(stats.net, currency)} className={pnlClass(stats.net)} />
        <Kpi label="Win rate" value={fmtPct(stats.winRate)} sub={`${stats.wins}W / ${stats.losses}L`} />
        <Kpi label="Profit factor" value={stats.profitFactor === Infinity ? "∞" : fmtNum(stats.profitFactor)} />
        <Kpi label="Prosečan R" value={fmtR(stats.avgR)}
          sub={stats.totalR !== null
            ? `ukupno ${fmtR(stats.totalR)} · iz ${stats.rCount}/${stats.count} trejd.`
            : stats.count ? "nijedan trejd nema početni SL" : undefined} />
        <Kpi label="Očekivanje / trejd" value={fmtSigned(stats.expectancy, currency)} className={pnlClass(stats.expectancy)} />
        <Kpi label="Trejdova" value={stats.count} sub={`max DD ${fmtMoney(stats.maxDrawdown, currency)}`} />
      </div>

      {open.length > 0 && (
        <Card title={`Otvorene pozicije (${open.length})`}
          action={<span className={`text-sm font-semibold tabular-nums ${pnlClass(floating)}`}>{fmtSigned(floating, currency)}</span>}>
          {open.map((t) => <TradeRow key={t.id} trade={t} account={accountById.get(t.account_id)} showAccount={!single} />)}
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={single ? "Balans" : "Kumulativni P&L"} className="lg:col-span-2">
          <EquityChart points={curve} currency={currency} />
        </Card>
        <Card title="Kalendar">
          <PnlCalendar trades={visibleTrades} currency={currency} accounts={accounts} showAccount={!single} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Poslednji trejdovi" className="lg:col-span-2"
          action={<Link to="/trades" className="text-xs text-sky-400">Svi →</Link>}>
          {recent.length ? recent.map((t) => (
            <TradeRow key={t.id} trade={t} account={accountById.get(t.account_id)} showAccount={!single} />
          )) : <Empty>Nema zatvorenih trejdova.</Empty>}
        </Card>
        <div className="space-y-4">
          {visibleAccounts.map((a) => <RulesCard key={a.id} account={a} trades={visibleLegs} />)}
        </div>
      </div>
    </div>
  );
}
