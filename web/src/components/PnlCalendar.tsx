import { useMemo, useState } from "react";
import { isClosedPosition, type Account, type Trade } from "../lib/types";
import { fmtMoney, fmtSigned, localDayKey, pnlClass } from "../lib/format";
import TradeRow from "./TradeRow";

const DAYS = ["Pon", "Uto", "Sre", "Čet", "Pet", "Sub", "Ned"];

interface DayData {
  pnl: number;
  trades: Trade[];
}

export default function PnlCalendar({ trades, currency, accounts, showAccount }: {
  trades: Trade[];
  currency?: string | null;
  accounts?: Account[];
  showAccount?: boolean;
}) {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selected, setSelected] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, DayData>();
    for (const t of trades) {
      if (!isClosedPosition(t) || !t.close_time) continue;
      const k = localDayKey(t.close_time);
      const cur = map.get(k) ?? { pnl: 0, trades: [] };
      cur.pnl += t.net_profit;
      cur.trades.push(t);
      map.set(k, cur);
    }
    for (const d of map.values()) d.trades.sort((a, b) => (a.close_time ?? "").localeCompare(b.close_time ?? ""));
    return map;
  }, [trades]);

  const accountById = useMemo(() => new Map((accounts ?? []).map((a) => [a.id, a])), [accounts]);

  const year = month.getFullYear();
  const m = month.getMonth();
  const monthPrefix = `${year}-${String(m + 1).padStart(2, "0")}`;
  const daysInMonth = new Date(year, m + 1, 0).getDate();
  const lead = (new Date(year, m, 1).getDay() + 6) % 7; // ponedeljak prvi
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  let monthPnl = 0;
  const maxAbs = Math.max(1, ...[...byDay.entries()]
    .filter(([k]) => k.startsWith(monthPrefix))
    .map(([, v]) => { monthPnl += v.pnl; return Math.abs(v.pnl); }));

  const title = month.toLocaleDateString("sr-Latn-RS", { month: "long", year: "numeric" });
  const shift = (n: number) => {
    setMonth(new Date(year, m + n, 1));
    setSelected(null);
  };

  const day = selected ? byDay.get(selected) : undefined;
  const dayTitle = selected
    ? new Date(`${selected}T12:00:00`).toLocaleDateString("sr-Latn-RS", { weekday: "long", day: "numeric", month: "long" })
    : "";

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <button className="rounded px-2 py-1 text-slate-400 hover:bg-slate-800" onClick={() => shift(-1)}>‹</button>
        <div className="text-center">
          <div className="text-sm font-medium capitalize">{title}</div>
          <div className={`text-xs ${monthPnl > 0 ? "text-emerald-400" : monthPnl < 0 ? "text-rose-400" : "text-slate-500"}`}>
            {fmtMoney(monthPnl, currency)}
          </div>
        </div>
        <button className="rounded px-2 py-1 text-slate-400 hover:bg-slate-800" onClick={() => shift(1)}>›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-slate-500">
        {DAYS.map((d) => <div key={d}>{d}</div>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((dayNum, i) => {
          if (dayNum === null) return <div key={i} />;
          const key = `${monthPrefix}-${String(dayNum).padStart(2, "0")}`;
          const v = byDay.get(key);
          const intensity = v ? 0.15 + 0.6 * Math.min(1, Math.abs(v.pnl) / maxAbs) : 0;
          const bg = v ? (v.pnl >= 0 ? `rgba(16,185,129,${intensity})` : `rgba(244,63,94,${intensity})`) : undefined;
          const isSelected = selected === key;
          const base = "flex aspect-square flex-col items-center justify-center rounded-md border text-[10px] sm:text-xs";
          const content = (
            <>
              <span className="text-slate-400">{dayNum}</span>
              {v && <span className="hidden font-medium tabular-nums sm:block">{Math.round(v.pnl)}</span>}
            </>
          );
          if (!v) {
            return <div key={i} className={`${base} border-slate-800/60`}>{content}</div>;
          }
          return (
            <button key={i} type="button"
              onClick={() => setSelected(isSelected ? null : key)}
              className={`${base} cursor-pointer transition hover:brightness-125 ${isSelected ? "border-sky-400 ring-1 ring-sky-400" : "border-slate-800/60"}`}
              style={{ background: bg }}
              title={`${v.trades.length} trejd(ova): ${fmtMoney(v.pnl, currency)}`}>
              {content}
            </button>
          );
        })}
      </div>

      {day && (
        <div className="mt-4 border-t border-slate-800 pt-3">
          <div className="mb-1 flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium capitalize">{dayTitle}</div>
              <div className="text-xs text-slate-500">
                {day.trades.length} {day.trades.length === 1 ? "trejd" : "trejda"} ·{" "}
                <span className={pnlClass(day.pnl)}>{fmtSigned(day.pnl, currency)}</span>
              </div>
            </div>
            <button className="rounded px-2 py-1 text-slate-400 hover:bg-slate-800" onClick={() => setSelected(null)}
              aria-label="Zatvori">✕</button>
          </div>
          {day.trades.map((t) => (
            <TradeRow key={t.id} trade={t} account={accountById.get(t.account_id)} showAccount={showAccount} />
          ))}
        </div>
      )}
    </div>
  );
}
