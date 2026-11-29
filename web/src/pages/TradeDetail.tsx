import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useData } from "../context/DataContext";
import { supabase } from "../lib/supabase";
import { rMultiple, type EquitySnapshot, type Trade } from "../lib/types";
import { fmtDateTime, fmtDuration, fmtMoney, fmtNum, fmtPrice, fmtR, fmtSigned, pnlClass } from "../lib/format";
import { Badge, Card, Empty, btnPrimary, inputClass } from "../components/ui";
import Screenshots from "../components/Screenshots";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-slate-400">{label}</div>
      <div className="mt-0.5 tabular-nums">{children}</div>
    </div>
  );
}

export default function TradeDetail() {
  const { id } = useParams();
  const { trades, accounts, patchTrade, session } = useData();
  const trade = trades.find((t) => String(t.id) === id);
  const account = accounts.find((a) => a.id === trade?.account_id);

  if (!trade) {
    return <Card><Empty>Trejd nije pronađen. <Link to="/trades" className="text-sky-400">Nazad</Link></Empty></Card>;
  }

  const cur = account?.currency;
  const r = rMultiple(trade);
  const open = trade.status === "open";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/trades" className="text-sm text-slate-400 hover:text-white">← Trejdovi</Link>
        <h1 className="ml-1 text-xl font-semibold">{trade.symbol}</h1>
        <Badge tone={trade.type === "buy" ? "blue" : "amber"}>{trade.type.toUpperCase()}</Badge>
        {open && <Badge tone="green">otvoren</Badge>}
        <span className={`ml-auto text-xl font-semibold tabular-nums ${pnlClass(trade.net_profit)}`}>
          {fmtSigned(trade.net_profit, cur)}
        </span>
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
          <Field label="Nalog">{account?.name ?? "–"}</Field>
          <Field label="Ticket">#{trade.ticket}</Field>
          <Field label="Lotovi">{fmtNum(trade.lots)}</Field>
          <Field label="R">{fmtR(r)}</Field>
          <Field label="Otvoren">{fmtDateTime(trade.open_time)}</Field>
          <Field label="Zatvoren">{open ? "–" : fmtDateTime(trade.close_time)}</Field>
          <Field label="Trajanje">{fmtDuration(trade.open_time, open ? null : trade.close_time)}</Field>
          <Field label="Rizik (početni SL)">{fmtMoney(trade.initial_risk, cur)}</Field>
          <Field label="Ulaz">{fmtPrice(trade.open_price)}</Field>
          <Field label="Izlaz">{open ? "–" : fmtPrice(trade.close_price)}</Field>
          <Field label="SL (početni / trenutni)">{fmtPrice(trade.initial_sl)} / {fmtPrice(trade.sl)}</Field>
          <Field label="TP">{fmtPrice(trade.tp)}</Field>
          <Field label="Profit">{fmtMoney(trade.profit, cur)}</Field>
          <Field label="Provizija / swap">{fmtMoney(trade.commission)} / {fmtMoney(trade.swap)}</Field>
          <Field label="Najveći minus (MAE)"><span className="text-rose-400">{fmtMoney(trade.min_profit, cur)}</span></Field>
          <Field label="Najveći plus (MFE)"><span className="text-emerald-400">{fmtMoney(trade.max_profit, cur)}</span></Field>
        </div>
        {trade.comment && <div className="mt-3 text-xs text-slate-500">MT4 komentar: {trade.comment}</div>}
      </Card>

      <SnapshotChart trade={trade} currency={cur} />
      <JournalForm trade={trade} onSaved={patchTrade} />
      {session && <Screenshots trade={trade} userId={session.user.id} onSaved={patchTrade} />}
    </div>
  );
}

function SnapshotChart({ trade, currency }: { trade: Trade; currency?: string | null }) {
  const [snaps, setSnaps] = useState<EquitySnapshot[] | null>(null);

  useEffect(() => {
    if (!trade.open_time) return;
    const end = trade.close_time ?? new Date().toISOString();
    supabase.from("equity_snapshots").select("*")
      .eq("account_id", trade.account_id)
      .gte("ts", new Date(new Date(trade.open_time).getTime() - 60_000).toISOString())
      .lte("ts", new Date(new Date(end).getTime() + 60_000).toISOString())
      .order("ts").limit(5000)
      .then(({ data }) => setSnaps((data as EquitySnapshot[]) ?? []));
  }, [trade.account_id, trade.open_time, trade.close_time]);

  const points = useMemo(() => {
    if (!snaps?.length) return [];
    const base = Number(snaps[0].balance ?? snaps[0].equity ?? 0);
    return snaps.map((s) => ({ time: new Date(s.ts).getTime(), value: Math.round((Number(s.equity) - base) * 100) / 100 }));
  }, [snaps]);

  if (snaps === null || points.length < 2) return null;
  return (
    <Card title="Equity naloga tokom trejda">
      <div style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
            <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]} stroke="#64748b" fontSize={11}
              tickFormatter={(t: number) => new Date(t).toLocaleTimeString("sr-Latn-RS", { hour: "2-digit", minute: "2-digit" })}
              tickLine={false} axisLine={false} minTickGap={30} />
            <YAxis stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} width={56} />
            <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
            <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
              labelFormatter={(t) => fmtDateTime(new Date(Number(t)).toISOString())}
              formatter={(v) => [fmtMoney(Number(v), currency), "Floating"]} />
            <Line type="monotone" dataKey="value" stroke="#60a5fa" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-xs text-slate-500">Promena equity-ja naloga u odnosu na početak trejda (uključuje i druge otvorene pozicije).</p>
    </Card>
  );
}

function JournalForm({ trade, onSaved }: { trade: Trade; onSaved: (t: Trade) => void }) {
  const { strategies } = useData();
  const [strategyId, setStrategyId] = useState(trade.strategy_id ?? "");
  const [setup, setSetup] = useState(trade.setup ?? "");
  const [tags, setTags] = useState(trade.tags.join(", "));
  const [rating, setRating] = useState<number | null>(trade.rating);
  const [notes, setNotes] = useState(trade.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setStrategyId(trade.strategy_id ?? "");
    setSetup(trade.setup ?? "");
    setTags(trade.tags.join(", "));
    setRating(trade.rating);
    setNotes(trade.notes ?? "");
  }, [trade.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setBusy(true);
    const patch = {
      strategy_id: strategyId || null,
      setup: setup.trim() || null,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      rating,
      notes: notes.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from("trades").update(patch).eq("id", trade.id).select().single();
    setBusy(false);
    if (error) return alert(`Greška: ${error.message}`);
    onSaved(data as Trade);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <Card title="Journal">
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-sm">
          <span className="text-xs text-slate-400">Strategija</span>
          <select className={`${inputClass} mt-1`} value={strategyId} onChange={(e) => setStrategyId(e.target.value)}>
            <option value="">– bez strategije –</option>
            {strategies.filter((s) => !s.archived || s.id === strategyId).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-xs text-slate-400">Setup</span>
          <input className={`${inputClass} mt-1`} value={setup} onChange={(e) => setSetup(e.target.value)} placeholder="npr. London breakout" />
        </label>
        <label className="text-sm">
          <span className="text-xs text-slate-400">Tagovi (odvojeni zarezom)</span>
          <input className={`${inputClass} mt-1`} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="FOMO, A+ setup, news" />
        </label>
      </div>
      <div className="mt-3">
        <span className="text-xs text-slate-400">Ocena izvršenja</span>
        <div className="mt-1 flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" onClick={() => setRating(rating === n ? null : n)}
              className={`text-2xl ${rating !== null && n <= rating ? "text-amber-400" : "text-slate-700"}`}>★</button>
          ))}
        </div>
      </div>
      <label className="mt-3 block text-sm">
        <span className="text-xs text-slate-400">Beleške</span>
        <textarea className={`${inputClass} mt-1 min-h-32`} value={notes} onChange={(e) => setNotes(e.target.value)}
          placeholder="Zašto sam ušao, šta sam video, kako sam vodio trejd, šta bih uradio drugačije..." />
      </label>
      <div className="mt-3 flex items-center gap-3">
        <button className={btnPrimary} disabled={busy} onClick={save}>{busy ? "Čuvam..." : "Sačuvaj"}</button>
        {saved && <span className="text-sm text-emerald-400">Sačuvano</span>}
      </div>
    </Card>
  );
}
