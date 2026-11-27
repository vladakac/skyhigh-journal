import { useMemo, useState } from "react";
import { useData, useDisplayCurrency } from "../context/DataContext";
import { computeStats } from "../lib/stats";
import { isPosition } from "../lib/types";
import { fmtPct, fmtR, fmtSigned, pnlClass } from "../lib/format";
import { Card, Empty, btnSecondary, inputClass } from "../components/ui";
import TradeRow from "../components/TradeRow";

type StatusFilter = "all" | "closed" | "open";
type ResultFilter = "all" | "win" | "loss";

export default function Trades() {
  const { accounts, visibleTrades, selectedAccountId } = useData();
  const currency = useDisplayCurrency();
  const [symbol, setSymbol] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [result, setResult] = useState<ResultFilter>("all");
  const [tag, setTag] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(100);

  const symbols = useMemo(
    () => [...new Set(visibleTrades.filter(isPosition).map((t) => t.symbol ?? ""))].filter(Boolean).sort(),
    [visibleTrades],
  );
  const tags = useMemo(() => {
    const s = new Set<string>();
    for (const t of visibleTrades) {
      t.tags.forEach((x) => s.add(x));
      if (t.setup) s.add(t.setup);
    }
    return [...s].sort();
  }, [visibleTrades]);

  const filtered = useMemo(() => {
    const fromTs = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const toTs = to ? new Date(`${to}T23:59:59`).getTime() : null;
    return visibleTrades
      .filter(isPosition)
      .filter((t) => (status === "all" ? t.status !== "missing" : t.status === status))
      .filter((t) => !symbol || t.symbol === symbol)
      .filter((t) => result === "all" || (result === "win" ? t.net_profit > 0 : t.net_profit < 0))
      .filter((t) => !tag || t.setup === tag || t.tags.includes(tag))
      .filter((t) => {
        const ts = new Date((t.close_time ?? t.open_time) ?? 0).getTime();
        return (fromTs === null || ts >= fromTs) && (toTs === null || ts <= toTs);
      })
      .sort((a, b) => ((b.close_time ?? b.open_time) ?? "").localeCompare((a.close_time ?? a.open_time) ?? ""));
  }, [visibleTrades, symbol, status, result, tag, from, to]);

  const stats = useMemo(() => computeStats(filtered), [filtered]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const anyFilter = symbol || status !== "all" || result !== "all" || tag || from || to;

  return (
    <div className="space-y-4">
      <Card>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <select className={inputClass} value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            <option value="">Svi simboli</option>
            {symbols.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
            <option value="all">Svi statusi</option>
            <option value="closed">Zatvoreni</option>
            <option value="open">Otvoreni</option>
          </select>
          <select className={inputClass} value={result} onChange={(e) => setResult(e.target.value as ResultFilter)}>
            <option value="all">Svi rezultati</option>
            <option value="win">Dobitni</option>
            <option value="loss">Gubitni</option>
          </select>
          <select className={inputClass} value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Svi setupi/tagovi</option>
            {tags.map((s) => <option key={s}>{s}</option>)}
          </select>
          <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="text-slate-400">{filtered.length} trejdova</span>
          <span className={pnlClass(stats.net)}>{fmtSigned(stats.net, currency)}</span>
          <span className="text-slate-400">Win rate {fmtPct(stats.winRate)}</span>
          {stats.totalR !== null && <span className="text-slate-400">{fmtR(stats.totalR)}</span>}
          {anyFilter && (
            <button className={`${btnSecondary} ml-auto py-1`} onClick={() => {
              setSymbol(""); setStatus("all"); setResult("all"); setTag(""); setFrom(""); setTo("");
            }}>Poništi filtere</button>
          )}
        </div>
      </Card>

      <Card>
        {filtered.length === 0 ? <Empty>Nema trejdova za izabrane filtere.</Empty> : (
          <>
            {filtered.slice(0, limit).map((t) => (
              <TradeRow key={t.id} trade={t} account={accountById.get(t.account_id)} showAccount={selectedAccountId === "all"} />
            ))}
            {filtered.length > limit && (
              <button className={`${btnSecondary} mt-3 w-full`} onClick={() => setLimit(limit + 100)}>
                Prikaži još ({filtered.length - limit})
              </button>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
