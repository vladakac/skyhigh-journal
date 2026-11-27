import { useState, type FormEvent } from "react";
import { useData } from "../context/DataContext";
import { supabase } from "../lib/supabase";
import { generateApiKey, sha256Hex, syncUrl } from "../lib/apikey";
import { ACCOUNT_TYPE_LABELS, type Account, type AccountType } from "../lib/types";
import { fmtAgo, fmtMoney } from "../lib/format";
import { Badge, Card, Empty, btnDanger, btnPrimary, btnSecondary, inputClass } from "../components/ui";

interface FormValues {
  name: string;
  account_type: AccountType;
  initial_balance: string;
  max_daily_loss_pct: string;
  max_loss_pct: string;
  profit_target_pct: string;
}

const PRESETS: Record<string, Partial<FormValues>> = {
  "FTMO Challenge": { account_type: "challenge", max_daily_loss_pct: "5", max_loss_pct: "10", profit_target_pct: "10" },
  "FTMO Verification": { account_type: "verification", max_daily_loss_pct: "5", max_loss_pct: "10", profit_target_pct: "5" },
  "FTMO Funded": { account_type: "funded", max_daily_loss_pct: "5", max_loss_pct: "10", profit_target_pct: "" },
  "Bez pravila": { max_daily_loss_pct: "", max_loss_pct: "", profit_target_pct: "" },
};

const toForm = (a?: Account): FormValues => ({
  name: a?.name ?? "",
  account_type: a?.account_type ?? "funded",
  initial_balance: a?.initial_balance?.toString() ?? "",
  max_daily_loss_pct: a?.max_daily_loss_pct?.toString() ?? "",
  max_loss_pct: a?.max_loss_pct?.toString() ?? "",
  profit_target_pct: a?.profit_target_pct?.toString() ?? "",
});

const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

function AccountForm({ initial, onSubmit, onCancel, submitLabel }: {
  initial: FormValues; onSubmit: (v: FormValues) => Promise<void>; onCancel?: () => void; submitLabel: string;
}) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<FormValues>) => setV((cur) => ({ ...cur, ...patch }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await onSubmit(v);
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(PRESETS).map(([label, p]) => (
          <button key={label} type="button" className={`${btnSecondary} px-2 py-1 text-xs`} onClick={() => set(p)}>{label}</button>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-sm md:col-span-2">
          <span className="text-xs text-slate-400">Naziv</span>
          <input className={`${inputClass} mt-1`} required value={v.name} onChange={(e) => set({ name: e.target.value })} placeholder="FTMO 100k Funded" />
        </label>
        <label className="text-sm">
          <span className="text-xs text-slate-400">Tip</span>
          <select className={`${inputClass} mt-1`} value={v.account_type} onChange={(e) => set({ account_type: e.target.value as AccountType })}>
            {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-xs text-slate-400">Početni balans (prazno = prvi depozit)</span>
          <input className={`${inputClass} mt-1`} inputMode="decimal" value={v.initial_balance} onChange={(e) => set({ initial_balance: e.target.value })} placeholder="100000" />
        </label>
        <label className="text-sm">
          <span className="text-xs text-slate-400">Maks. dnevni gubitak %</span>
          <input className={`${inputClass} mt-1`} inputMode="decimal" value={v.max_daily_loss_pct} onChange={(e) => set({ max_daily_loss_pct: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="text-xs text-slate-400">Maks. ukupni gubitak %</span>
          <input className={`${inputClass} mt-1`} inputMode="decimal" value={v.max_loss_pct} onChange={(e) => set({ max_loss_pct: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="text-xs text-slate-400">Profit cilj %</span>
          <input className={`${inputClass} mt-1`} inputMode="decimal" value={v.profit_target_pct} onChange={(e) => set({ profit_target_pct: e.target.value })} />
        </label>
      </div>
      <div className="flex gap-2">
        <button className={btnPrimary} disabled={busy}>{busy ? "Čuvam..." : submitLabel}</button>
        {onCancel && <button type="button" className={btnSecondary} onClick={onCancel}>Otkaži</button>}
      </div>
    </form>
  );
}

function ApiKeyModal({ apiKey, onClose }: { apiKey: string; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  };
  const origin = window.location.origin;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5">
        <h2 className="text-lg font-semibold">Podešavanje EA-a</h2>
        <p className="mt-1 text-sm text-amber-300">Ključ se prikazuje samo sada. Ako ga izgubiš, napravi novi.</p>

        {[["ApiUrl", syncUrl()], ["ApiKey", apiKey]].map(([label, value]) => (
          <div key={label} className="mt-4">
            <div className="text-xs text-slate-400">{label}</div>
            <div className="mt-1 flex gap-2">
              <code className="flex-1 break-all rounded-lg bg-slate-950 px-3 py-2 text-sm">{value}</code>
              <button className={btnSecondary} onClick={() => copy(label, value)}>{copied === label ? "✓" : "Kopiraj"}</button>
            </div>
          </div>
        ))}

        <ol className="mt-5 list-decimal space-y-1.5 pl-5 text-sm text-slate-300">
          <li>MT4: <b>Tools → Options → Expert Advisors</b> → štikliraj <b>Allow WebRequest for listed URL</b> i dodaj <code>{origin}</code>.</li>
          <li>Na istoj kartici štikliraj <b>Allow DLL imports</b> (za sprečavanje sleep-a).</li>
          <li>U <b>Account History</b> klikni desnim → <b>All History</b>.</li>
          <li>Prevuci <b>JournalSync</b> na bilo koji chart i upiši ApiUrl i ApiKey u Inputs.</li>
          <li>Na chartu treba da piše „Sinhronizovano”, a ovde će se pojaviti trejdovi.</li>
        </ol>
        <button className={`${btnPrimary} mt-5 w-full`} onClick={onClose}>Gotovo</button>
      </div>
    </div>
  );
}

export default function Accounts() {
  const { accounts, trades, patchAccount, removeAccount } = useData();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);

  const payload = (v: FormValues) => ({
    name: v.name.trim(),
    account_type: v.account_type,
    initial_balance: numOrNull(v.initial_balance),
    max_daily_loss_pct: numOrNull(v.max_daily_loss_pct),
    max_loss_pct: numOrNull(v.max_loss_pct),
    profit_target_pct: numOrNull(v.profit_target_pct),
  });

  async function create(v: FormValues) {
    const key = generateApiKey();
    const { data, error } = await supabase.from("accounts")
      .insert({ ...payload(v), platform: "mt4", api_key_hash: await sha256Hex(key) })
      .select().single();
    if (error) return alert(`Greška: ${error.message}`);
    patchAccount(data as Account);
    setAdding(false);
    setNewKey(key);
  }

  async function update(id: string, v: FormValues) {
    const { data, error } = await supabase.from("accounts").update(payload(v)).eq("id", id).select().single();
    if (error) return alert(`Greška: ${error.message}`);
    patchAccount(data as Account);
    setEditing(null);
  }

  async function regenerate(a: Account) {
    if (!confirm(`Napraviti novi API ključ za "${a.name}"? Stari ključ odmah prestaje da radi.`)) return;
    const key = generateApiKey();
    const { data, error } = await supabase.from("accounts")
      .update({ api_key_hash: await sha256Hex(key) }).eq("id", a.id).select().single();
    if (error) return alert(`Greška: ${error.message}`);
    patchAccount(data as Account);
    setNewKey(key);
  }

  async function remove(a: Account) {
    const n = trades.filter((t) => t.account_id === a.id).length;
    if (!confirm(`Trajno obrisati nalog "${a.name}" i ${n} trejdova sa beleškama? Ovo se ne može vratiti.`)) return;
    const { error } = await supabase.from("accounts").delete().eq("id", a.id);
    if (error) return alert(`Greška: ${error.message}`);
    removeAccount(a.id);
  }

  return (
    <div className="space-y-4">
      {newKey && <ApiKeyModal apiKey={newKey} onClose={() => setNewKey(null)} />}

      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Nalozi</h1>
        {!adding && <button className={btnPrimary} onClick={() => setAdding(true)}>+ Novi nalog</button>}
      </div>

      {adding && (
        <Card title="Novi nalog">
          <AccountForm initial={toForm()} submitLabel="Napravi i generiši API ključ" onSubmit={create} onCancel={() => setAdding(false)} />
        </Card>
      )}

      {accounts.length === 0 && !adding && <Card><Empty>Dodaj nalog da bi dobio API ključ za EA.</Empty></Card>}

      {accounts.map((a) => {
        const stale = !a.last_sync_at || Date.now() - new Date(a.last_sync_at).getTime() > 5 * 60_000;
        return (
          <Card key={a.id}
            title={<span className="normal-case tracking-normal text-slate-100">{a.name}</span>}
            action={<div className="flex gap-1.5">
              <Badge tone="blue">{ACCOUNT_TYPE_LABELS[a.account_type]}</Badge>
              {a.read_only && <Badge>investor</Badge>}
            </div>}>
            {editing === a.id ? (
              <AccountForm initial={toForm(a)} submitLabel="Sačuvaj" onSubmit={(v) => update(a.id, v)} onCancel={() => setEditing(null)} />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                  <div><div className="text-xs text-slate-400">MT4 nalog</div>{a.account_number ?? "čeka prvi sync"}</div>
                  <div><div className="text-xs text-slate-400">Server</div>{a.server ?? "–"}</div>
                  <div><div className="text-xs text-slate-400">Balans</div>{fmtMoney(a.balance, a.currency)}</div>
                  <div>
                    <div className="text-xs text-slate-400">Poslednji sync</div>
                    <span className={stale ? "text-amber-300" : "text-emerald-400"}>{fmtAgo(a.last_sync_at)}</span>
                  </div>
                  <div><div className="text-xs text-slate-400">Početni balans</div>{a.initial_balance ? fmtMoney(a.initial_balance) : "auto"}</div>
                  <div><div className="text-xs text-slate-400">Dnevni / maks. gubitak</div>{a.max_daily_loss_pct ?? "–"}% / {a.max_loss_pct ?? "–"}%</div>
                  <div><div className="text-xs text-slate-400">Profit cilj</div>{a.profit_target_pct ? `${a.profit_target_pct}%` : "–"}</div>
                  <div><div className="text-xs text-slate-400">EA verzija</div>{a.ea_version ?? "–"}</div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className={btnSecondary} onClick={() => setEditing(a.id)}>Izmeni</button>
                  <button className={btnSecondary} onClick={() => regenerate(a)}>Novi API ključ</button>
                  <button className={`${btnDanger} ml-auto`} onClick={() => remove(a)}>Obriši</button>
                </div>
              </>
            )}
          </Card>
        );
      })}
    </div>
  );
}
