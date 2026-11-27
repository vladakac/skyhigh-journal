import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CurvePoint } from "../lib/stats";
import { fmtDateTime, fmtMoney } from "../lib/format";
import { Empty } from "./ui";

export default function EquityChart({ points, currency, height = 260 }: {
  points: CurvePoint[]; currency?: string | null; height?: number;
}) {
  if (points.length < 2) return <Empty>Nema dovoljno zatvorenih trejdova za grafik.</Empty>;
  const first = points[0].value;
  const last = points[points.length - 1].value;
  const color = last >= first ? "#34d399" : "#fb7185";

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#1e293b" vertical={false} />
          <XAxis
            dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => new Date(t).toLocaleDateString("sr-Latn-RS", { day: "2-digit", month: "2-digit" })}
            stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} minTickGap={30}
          />
          <YAxis
            domain={["auto", "auto"]} stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} width={64}
            tickFormatter={(v: number) => fmtMoney(v).replace(/,\d+$/, "")}
          />
          <Tooltip
            contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
            labelFormatter={(t) => fmtDateTime(new Date(Number(t)).toISOString())}
            formatter={(v) => [fmtMoney(Number(v), currency), "Vrednost"]}
          />
          <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2} fill="url(#eqFill)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
