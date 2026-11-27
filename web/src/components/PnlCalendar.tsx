import { useMemo, useState } from "react";
import { isClosedPosition, type Trade } from "../lib/types";
import { fmtMoney, localDayKey } from "../lib/format";

const DAYS = ["Pon", "Uto", "Sre", "Čet", "Pet", "Sub", "Ned"];

export default function PnlCalendar({ trades, currency }: { trades: Trade[]; currency?: string | null }) {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const byDay = useMemo(() => {
    const map = new Map<string, { pnl: number; count: number }>();
    for (const t of trades) {
      if (!isClosedPosition(t) || !t.close_time) continue;
      const k = localDayKey(t.close_time);
      const cur = map.get(k) ?? { pnl: 0, count: 0 };
      cur.pnl += t.net_profit;
      cur.count++;
      map.set(k, cur);
    }
    return map;
  }, [trades]);

  const year = month.getFullYear();
  const m = month.getMonth();
  const daysInMonth = new Date(year, m + 1, 0).getDate();
  const lead = (new Date(year, m, 1).getDay() + 6) % 7; // ponedeljak prvi
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  let monthPnl = 0;
  const maxAbs = Math.max(1, ...[...byDay.entries()]
    .filter(([k]) => k.startsWith(`${year}-${String(m + 1).padStart(2, "0")}`))
    .map(([, v]) => { monthPnl += v.pnl; return Math.abs(v.pnl); }));

  const title = month.toLocaleDateString("sr-Latn-RS", { month: "long", year: "numeric" });
  const shift = (n: number) => setMonth(new Date(year, m + n, 1));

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
        {cells.map((day, i) => {
          if (day === null) return <div key={i} />;
          const key = `${year}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const v = byDay.get(key);
          const intensity = v ? 0.15 + 0.6 * Math.min(1, Math.abs(v.pnl) / maxAbs) : 0;
          const bg = v ? (v.pnl >= 0 ? `rgba(16,185,129,${intensity})` : `rgba(244,63,94,${intensity})`) : undefined;
          return (
            <div key={i} className="flex aspect-square flex-col items-center justify-center rounded-md border border-slate-800/60 text-[10px] sm:text-xs"
              style={{ background: bg }} title={v ? `${v.count} trejd(ova): ${fmtMoney(v.pnl, currency)}` : undefined}>
              <span className="text-slate-400">{day}</span>
              {v && <span className="hidden font-medium tabular-nums sm:block">{Math.round(v.pnl)}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
