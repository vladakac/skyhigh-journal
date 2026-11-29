import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useData } from "../context/DataContext";
import { supabase } from "../lib/supabase";
import { normalizeTimeframe, sortTimeframes } from "../lib/instrument";
import type { Strategy, UserSettings } from "../lib/types";
import { Card, Empty, btnDanger, btnPrimary, btnSecondary, inputClass } from "../components/ui";

function StrategyRow({ s, onSaved, onDeleted, usage }: {
  s: Strategy; onSaved: (s: Strategy) => void; onDeleted: (id: string) => void; usage: number;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(s.name);
  const [description, setDescription] = useState(s.description ?? "");

  async function update(patch: Partial<Strategy>) {
    const { data, error } = await supabase.from("strategies").update(patch).eq("id", s.id).select().single();
    if (error) return alert(error.code === "23505" ? "Strategija sa tim imenom već postoji." : error.message);
    onSaved(data as Strategy);
    setEditing(false);
  }

  async function remove() {
    const msg = usage
      ? `Obrisati strategiju "${s.name}"? ${usage} trejd(ova) će ostati bez strategije. Ako želiš da sačuvaš istoriju, bolje je da je arhiviraš.`
      : `Obrisati strategiju "${s.name}"?`;
    if (!confirm(msg)) return;
    const { error } = await supabase.from("strategies").delete().eq("id", s.id);
    if (error) return alert(error.message);
    onDeleted(s.id);
  }

  if (editing) {
    return (
      <div className="space-y-2 border-b border-slate-800/70 py-3 last:border-0">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
        <textarea className={`${inputClass} min-h-16`} value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder="Pravila strategije (opciono)" />
        <div className="flex gap-2">
          <button className={btnPrimary} onClick={() => update({ name: name.trim(), description: description.trim() || null })}>Sačuvaj</button>
          <button className={btnSecondary} onClick={() => setEditing(false)}>Otkaži</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 border-b border-slate-800/70 py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <div className={`font-medium ${s.archived ? "text-slate-500 line-through" : ""}`}>{s.name}</div>
        {s.description && <div className="mt-0.5 whitespace-pre-line text-xs text-slate-400">{s.description}</div>}
        <div className="mt-0.5 text-xs text-slate-500">{usage} trejd(ova){s.archived ? " · arhivirana" : ""}</div>
      </div>
      <div className="flex flex-wrap justify-end gap-1.5">
        <button className={`${btnSecondary} px-2 py-1 text-xs`} onClick={() => setEditing(true)}>Izmeni</button>
        <button className={`${btnSecondary} px-2 py-1 text-xs`} onClick={() => update({ archived: !s.archived })}>
          {s.archived ? "Vrati" : "Arhiviraj"}
        </button>
        <button className={`${btnDanger} px-2 py-1 text-xs`} onClick={remove}>Obriši</button>
      </div>
    </div>
  );
}

export default function BacktestSettings() {
  const { strategies, settings, backtests, trades, patchStrategy, removeStrategy, setSettings } = useData();
  const [newName, setNewName] = useState("");
  const [newTf, setNewTf] = useState("");
  const [risk, setRisk] = useState(String(settings.default_risk_pct));
  const [saved, setSaved] = useState(false);

  const usage = (id: string) =>
    backtests.filter((b) => b.strategy_id === id).length + trades.filter((t) => t.strategy_id === id).length;

  async function addStrategy(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const { data, error } = await supabase.from("strategies").insert({ name }).select().single();
    if (error) return alert(error.code === "23505" ? "Strategija sa tim imenom već postoji." : error.message);
    patchStrategy(data as Strategy);
    setNewName("");
  }

  async function saveSettings(next: UserSettings) {
    const { data, error } = await supabase.from("user_settings")
      .upsert({ timeframes: next.timeframes, default_risk_pct: next.default_risk_pct, updated_at: new Date().toISOString() })
      .select().single();
    if (error) return alert(error.message);
    const row = data as UserSettings;
    setSettings({ ...row, default_risk_pct: Number(row.default_risk_pct) });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  function addTimeframe(e: FormEvent) {
    e.preventDefault();
    const tf = normalizeTimeframe(newTf);
    if (!/^\d+(s|m|h|D|W|M)$/.test(tf)) return alert("Upiši timeframe kao npr. 5m, 15m, 1h, 4h, 1D, 1W.");
    saveSettings({ ...settings, timeframes: sortTimeframes([...settings.timeframes, tf]) });
    setNewTf("");
  }

  const removeTimeframe = (tf: string) =>
    saveSettings({ ...settings, timeframes: settings.timeframes.filter((t) => t !== tf) });

  const active = strategies.filter((s) => !s.archived);
  const archived = strategies.filter((s) => s.archived);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link to="/backtest" className="text-sm text-slate-400 hover:text-white">← Backtest</Link>
        <h1 className="text-lg font-semibold">Podešavanja</h1>
        {saved && <span className="text-sm text-emerald-400">Sačuvano</span>}
      </div>

      <Card title="Strategije">
        <form onSubmit={addStrategy} className="mb-2 flex gap-2">
          <input className={inputClass} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Naziv nove strategije" />
          <button className={btnPrimary} disabled={!newName.trim()}>Dodaj</button>
        </form>
        <p className="mb-2 text-xs text-slate-500">Iste strategije biraš i za backtest i za prave trejdove.</p>
        {strategies.length === 0 ? <Empty>Još nema strategija.</Empty> : (
          <>
            {active.map((s) => <StrategyRow key={s.id} s={s} usage={usage(s.id)} onSaved={patchStrategy} onDeleted={removeStrategy} />)}
            {archived.length > 0 && <div className="mt-3 text-xs uppercase tracking-wide text-slate-500">Arhivirane</div>}
            {archived.map((s) => <StrategyRow key={s.id} s={s} usage={usage(s.id)} onSaved={patchStrategy} onDeleted={removeStrategy} />)}
          </>
        )}
      </Card>

      <Card title="Omiljeni timeframe-ovi">
        <div className="mb-3 flex flex-wrap gap-2">
          {sortTimeframes(settings.timeframes).map((tf) => (
            <span key={tf} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm">
              {tf}
              <button className="text-slate-500 hover:text-rose-400" onClick={() => removeTimeframe(tf)} aria-label={`Ukloni ${tf}`}>✕</button>
            </span>
          ))}
        </div>
        <form onSubmit={addTimeframe} className="flex gap-2">
          <input className={`${inputClass} max-w-40`} value={newTf} onChange={(e) => setNewTf(e.target.value)} placeholder="npr. 2h" />
          <button className={btnSecondary} disabled={!newTf.trim()}>Dodaj</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">Timeframe sa TradingView grafa se u formi uvek pojavi, čak i ako nije na ovoj listi.</p>
      </Card>

      <Card title="Podrazumevani rizik">
        <div className="flex items-center gap-2">
          <input className={`${inputClass} max-w-28`} inputMode="decimal" value={risk} onChange={(e) => setRisk(e.target.value)} />
          <span className="text-sm text-slate-400">% po trejdu</span>
          <button className={btnSecondary} onClick={() => {
            const v = Number(risk.replace(",", "."));
            if (!Number.isFinite(v) || v <= 0) return alert("Upiši ispravan procenat.");
            saveSettings({ ...settings, default_risk_pct: v });
          }}>Sačuvaj</button>
        </div>
        <p className="mt-2 text-xs text-slate-500">Koristi se kad TradingView alat nema podešen rizik u procentima.</p>
      </Card>
    </div>
  );
}
