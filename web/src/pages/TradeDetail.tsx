import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useData } from "../context/DataContext";
import { supabase } from "../lib/supabase";
import { rMultiple, type EquitySnapshot, type Trade } from "../lib/types";
import { fmtDateTime, fmtDuration, fmtMoney, fmtNum, fmtPrice, fmtR, fmtSigned, pnlClass } from "../lib/format";
import { Badge, Card, Empty, btnPrimary, inputClass } from "../components/ui";
import Screenshots from "../components/Screenshots";
import { riskFromInitialSl } from "../lib/risk";
import { legInfo } from "../lib/positions";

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
  const { positions, accounts, patchTrade, session } = useData();
  // link može da vodi na bilo koji deo pozicije (MT4 ticket ostatka), prikazuje se cela pozicija
  const trade = positions.find((t) => String(t.id) === id || t.legs?.some((l) => String(l.id) === id));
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
          <Field label="Max R (koliko je otišao)">{trade.max_r ? `${fmtNum(trade.max_r)}R` : "–"}</Field>
        </div>
        {trade.comment && <div className="mt-3 text-xs text-slate-500">MT4 komentar: {trade.comment}</div>}
        {!open && (trade.initial_risk === null || trade.initial_sl_manual || trade.risk_estimated) && (
          <InitialSlEditor key={trade.id} trade={trade} currency={cur} onSaved={patchTrade} />
        )}
      </Card>

      {trade.legs && <LegsCard trade={trade} currency={cur} />}
      <SnapshotChart trade={trade} currency={cur} />
      <JournalForm trade={trade} onSaved={patchTrade} />
      {session && <Screenshots trade={trade} userId={session.user.id} onSaved={patchTrade} />}
    </div>
  );
}

/** Delovi pozicije (MT4 partiali): lotovi, % pozicije, na kom R je zatvoren i doprinos ukupnom R */
function LegsCard({ trade, currency }: { trade: Trade; currency?: string | null }) {
  const info = legInfo(trade);
  const total = rMultiple(trade);
  return (
    <Card title={`Partiali (${info.length} dela)`}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-400">
            <tr className="text-left">
              <th className="py-1.5 font-normal"></th>
              <th className="py-1.5 text-right font-normal">Lot</th>
              <th className="py-1.5 text-right font-normal">% poz.</th>
              <th className="py-1.5 text-right font-normal">Zatvoren</th>
              <th className="py-1.5 text-right font-normal">Na R</th>
              <th className="py-1.5 text-right font-normal">P&L</th>
              <th className="py-1.5 text-right font-normal">Doprinos</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {info.map(({ leg, pct, exitR, contribution }, i) => (
              <tr key={leg.id} className="border-t border-slate-800/70">
                <td className="py-1.5 text-slate-300">
                  {leg.status === "open" ? "Ostatak (otvoren)" : i === info.length - 1 ? "Ostatak" : `Partial ${i + 1}`}
                  <div className="text-[11px] text-slate-500">#{leg.ticket}</div>
                </td>
                <td className="py-1.5 text-right">{fmtNum(leg.lots)}</td>
                <td className="py-1.5 text-right">{fmtNum(pct, 1)}%</td>
                <td className="py-1.5 text-right text-xs text-slate-400">
                  {leg.status === "open" ? "–" : <>{fmtDateTime(leg.close_time)}<div>{fmtPrice(leg.close_price)}</div></>}
                </td>
                <td className="py-1.5 text-right">{exitR !== null ? fmtR(exitR) : "–"}</td>
                <td className={`py-1.5 text-right ${pnlClass(leg.net_profit)}`}>{fmtSigned(leg.net_profit, currency)}</td>
                <td className={`py-1.5 text-right font-medium ${pnlClass(contribution)}`}>{contribution !== null ? fmtR(contribution) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-sm">
        {total !== null ? (
          <span>Ukupno: {info.filter((x) => x.contribution !== null).map((x) => fmtR(x.contribution)).join(" + ")} = <b className={pnlClass(total)}>{fmtR(total)}</b></span>
        ) : <span className="text-slate-500">Upiši početni SL da bi se video R po delovima.</span>}
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        "Na R" je cena zatvaranja dela u odnosu na početni SL. "Doprinos" je neto P&L dela podeljen rizikom cele pozicije (uključuje proviziju i swap).
      </p>
    </Card>
  );
}

/** Ručni unos početnog SL-a za trejdove gde ga EA nije video; iz njega se računa rizik i R */
function InitialSlEditor({ trade, currency, onSaved }: {
  trade: Trade; currency?: string | null; onSaved: (t: Trade) => void;
}) {
  const manual = !!trade.initial_sl_manual;
  const estimated = !!trade.risk_estimated;
  // EA je zabeležio SL koji ne može biti početni (pomeren bliže ulazu, na BE ili u profit)
  const recordedButInvalid = !manual && !estimated && trade.initial_sl !== null;
  const [editing, setEditing] = useState(!manual && !estimated);
  const [value, setValue] = useState((manual || estimated) && trade.initial_sl ? String(trade.initial_sl) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sl = Number(value.replace(",", ".").trim());
  const preview = value.trim() ? riskFromInitialSl(trade, sl) : null;

  async function save() {
    if (!preview || "error" in preview) return setError(preview && "error" in preview ? preview.error : "Upiši cenu SL-a.");
    setBusy(true);
    const { data, error: err } = await supabase.from("trades")
      .update({ initial_sl: sl, initial_risk: preview.risk, initial_sl_manual: true, updated_at: new Date().toISOString() })
      .eq("id", trade.id).select().single();
    setBusy(false);
    if (err) return setError(err.message.includes("permission") ? "Prvo pokreni SQL 0004 u Supabase-u." : err.message);
    onSaved(data as Trade);
    setEditing(false);
    setError(null);
  }

  async function clear() {
    // vraća SL koji je zabeležio EA (poslednji SL iz MT4 istorije), isto ono što bi EA ponovo upisao
    const eaSl = trade.sl;
    if (!confirm(eaSl
      ? `Ukloniti ručno upisan početni SL? Vraća se SL koji je zabeležio EA (${fmtPrice(eaSl)}).`
      : "Ukloniti ručno upisan početni SL? Trejd će opet biti bez R.")) return;
    const { data, error: err } = await supabase.from("trades")
      .update({ initial_sl: eaSl, initial_risk: null, initial_sl_manual: false, updated_at: new Date().toISOString() })
      .eq("id", trade.id).select().single();
    if (err) return setError(err.message);
    onSaved(data as Trade);
    setValue("");
    setEditing(true);
  }

  if (!editing) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 text-sm">
        {manual
          ? <span className="text-slate-400">Početni SL <b className="text-slate-200">{fmtPrice(trade.initial_sl)}</b> je upisan ručno</span>
          : <span className="text-slate-400">Rizik je izračunat iz SL-a <b className="text-slate-200">{fmtPrice(trade.initial_sl)}</b> koji je zabeležio EA</span>}
        <button className="text-xs text-sky-400 hover:underline" onClick={() => setEditing(true)}>
          {manual ? "Izmeni" : "Drugi početni SL?"}
        </button>
        {manual && <button className="text-xs text-rose-400 hover:underline" onClick={clear}>Ukloni</button>}
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-lg border border-amber-700/60 bg-amber-950/20 p-3">
      <div className="text-sm text-amber-200">
        {manual || estimated
          ? "Izmena početnog SL-a"
          : recordedButInvalid
            ? `SL koji je zabeležio EA (${fmtPrice(trade.initial_sl)}) nije početni, jer je pomeren tokom trejda. Upiši početni SL da bi trejd imao R.`
            : "Početni SL nije poznat, pa ovaj trejd nema R."}
      </div>
      <p className="mt-0.5 text-xs text-slate-400">
        Upiši cenu na kojoj je SL stajao kad si otvorio trejd. Rizik i R se izračunaju sami.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input className={`${inputClass} max-w-40`} inputMode="decimal" value={value} autoFocus={manual}
          onChange={(e) => { setValue(e.target.value); setError(null); }}
          placeholder={trade.type === "buy" ? "ispod ulaza" : "iznad ulaza"} />
        <button className={btnPrimary} disabled={busy || !value.trim()} onClick={save}>{busy ? "Čuvam..." : "Sačuvaj"}</button>
        {(manual || estimated) && <button className="text-xs text-slate-400 hover:text-white" onClick={() => setEditing(false)}>Otkaži</button>}
        {preview && "risk" in preview && (
          <span className="text-sm text-slate-300">
            Rizik {fmtMoney(preview.risk, currency)} → <b className={pnlClass(trade.net_profit)}>{fmtR(trade.net_profit / preview.risk)}</b>
          </span>
        )}
      </div>
      {(error || (preview && "error" in preview)) && (
        <div className="mt-1 text-xs text-rose-400">{error ?? (preview && "error" in preview ? preview.error : "")}</div>
      )}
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
