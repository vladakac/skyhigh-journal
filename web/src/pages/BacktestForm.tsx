import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useData } from "../context/DataContext";
import { supabase } from "../lib/supabase";
import { parseTvPosition } from "../lib/tvclip";
import { distance, normalizeTimeframe, roundPrice, sortTimeframes } from "../lib/instrument";
import { backtestResult, computeRR, fmtRValue, priceWarning } from "../lib/backtest";
import { compressImage, extractUrl, isLink } from "../lib/images";
import { OUTCOME_LABELS, type BacktestOutcome, type BacktestTrade } from "../lib/types";
import { fmtNum } from "../lib/format";
import { Card, btnDanger, btnPrimary, btnSecondary, inputClass } from "../components/ui";
import ScreenshotEditor, { type ScreenshotItem } from "../components/ScreenshotEditor";

interface FormState {
  symbol: string;
  exchange: string;
  timeframe: string;
  direction: "long" | "short";
  entryTime: string; // datetime-local
  entry: string;
  sl: string;
  tp: string;
  tickSize: string;
  riskPct: string;
  strategyId: string;
  outcome: BacktestOutcome | "open";
  manualR: string;
  partials: { r: string; pct: string }[];
  maxR: string;
  entryReason: string;
  tpReason: string;
  notes: string;
  tags: string;
  source: "manual" | "tradingview";
  raw: unknown;
}

const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const num = (s: string) => {
  const v = Number(s.replace(",", ".").trim());
  return s.trim() === "" || !Number.isFinite(v) ? null : v;
};

function emptyForm(defaults: Partial<FormState> = {}): FormState {
  return {
    symbol: "", exchange: "", timeframe: "", direction: "long",
    entryTime: toLocalInput(new Date()),
    entry: "", sl: "", tp: "", tickSize: "",
    riskPct: "", strategyId: "", outcome: "open", manualR: "", partials: [], maxR: "",
    entryReason: "", tpReason: "", notes: "", tags: "",
    source: "manual", raw: null,
    ...defaults,
  };
}

/** Za ručno zatvoren trejd: R na kom je zatvoren ostatak, izveden iz ukupnog R i partiala */
function manualRestR(b: BacktestTrade): string {
  if (b.outcome !== "manual" || b.result_r === null) return "";
  const used = b.partials.reduce((s, p) => s + p.pct, 0);
  const realized = b.partials.reduce((s, p) => s + (p.pct / 100) * p.r, 0);
  const rest = 100 - used;
  if (rest <= 0) return "";
  return String(Math.round(((b.result_r - realized) / (rest / 100)) * 100) / 100);
}

function fromTrade(b: BacktestTrade): FormState {
  return {
    symbol: b.symbol,
    exchange: b.exchange ?? "",
    timeframe: b.timeframe ?? "",
    direction: b.direction,
    entryTime: b.entry_time ? toLocalInput(new Date(b.entry_time)) : "",
    entry: String(b.entry_price),
    sl: String(b.sl_price),
    tp: b.tp_price !== null ? String(b.tp_price) : "",
    tickSize: b.tick_size !== null ? String(b.tick_size) : "",
    riskPct: b.risk_pct !== null ? String(b.risk_pct) : "",
    strategyId: b.strategy_id ?? "",
    outcome: b.outcome ?? "open",
    manualR: manualRestR(b),
    partials: b.partials.map((p) => ({ r: String(p.r), pct: String(p.pct) })),
    maxR: b.max_r !== null ? String(b.max_r) : "",
    entryReason: b.entry_reason ?? "",
    tpReason: b.tp_reason ?? "",
    notes: b.notes ?? "",
    tags: b.tags.join(", "),
    source: b.source,
    raw: b.raw,
  };
}

function Label({ text, children, className = "" }: { text: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="text-xs text-slate-400">{text}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);

export default function BacktestForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { backtests, strategies, settings, session, patchBacktest, removeBacktest } = useData();
  const existing = id ? backtests.find((b) => String(b.id) === id) : undefined;

  const newDefaults = useCallback((): Partial<FormState> => {
    const last = [...backtests].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return {
      riskPct: String(last?.risk_pct ?? settings.default_risk_pct),
      strategyId: last?.strategy_id ?? "",
      timeframe: last?.timeframe ?? "",
    };
  }, [backtests, settings.default_risk_pct]);

  const [form, setForm] = useState<FormState>(() => (existing ? fromTrade(existing) : emptyForm(newDefaults())));
  const [screens, setScreens] = useState<ScreenshotItem[]>(existing?.screenshots ?? []);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const loadedId = useRef<string | undefined>(existing ? id : undefined);

  // kad se podaci učitaju posle otvaranja direktnog linka na trejd
  useEffect(() => {
    if (existing && loadedId.current !== id) {
      loadedId.current = id;
      setForm(fromTrade(existing));
      setScreens(existing.screenshots);
    }
  }, [existing, id]);

  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  // ---------- izračunavanja ----------
  const entry = num(form.entry);
  const sl = num(form.sl);
  const tp = num(form.tp);
  const tick = num(form.tickSize);
  const rr = entry !== null && sl !== null ? computeRR(entry, sl, tp) : null;
  const slDist = entry !== null && sl !== null && form.symbol ? distance(form.symbol, entry, sl, tick) : null;
  const tpDist = entry !== null && tp !== null && form.symbol ? distance(form.symbol, entry, tp, tick) : null;
  const warning = entry !== null && sl !== null ? priceWarning(form.direction, entry, sl, tp) : null;
  const outcome = form.outcome === "open" ? null : form.outcome;
  const partialList = form.partials
    .filter((p) => p.r.trim() !== "" || p.pct.trim() !== "")
    .map((p) => ({ r: num(p.r) ?? NaN, pct: num(p.pct) ?? NaN }));
  const result = backtestResult(partialList, outcome, rr, num(form.manualR));
  const r = result.total;
  const risk = num(form.riskPct);
  const pct = r !== null && risk !== null ? r * risk : null;

  const timeframes = useMemo(
    () => sortTimeframes([...settings.timeframes, form.timeframe].filter(Boolean)),
    [settings.timeframes, form.timeframe],
  );
  const strategyOptions = strategies.filter((s) => !s.archived || s.id === form.strategyId);

  // ---------- Ctrl+V: TradingView alat, slika ili link ----------
  const applyTv = useCallback((html: string) => {
    const p = parseTvPosition(html);
    if (!p) return false;
    setForm((f) => ({
      ...f,
      symbol: p.symbol,
      exchange: p.exchange ?? "",
      timeframe: p.timeframe || f.timeframe,
      direction: p.direction,
      entryTime: p.entryTime ? toLocalInput(p.entryTime) : f.entryTime,
      entry: String(p.entryPrice),
      sl: String(p.slPrice),
      tp: String(p.tpPrice),
      tickSize: String(p.tickSize),
      riskPct: p.riskPct !== null ? String(p.riskPct) : f.riskPct,
      source: "tradingview",
      raw: p.raw,
    }));
    setNotice({
      tone: "ok",
      text: `Popunjeno iz TradingView-a: ${p.symbol} ${p.direction.toUpperCase()} ${p.timeframe}, R:R ${fmtNum(p.rr)}`,
    });
    return true;
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData;
      if (!data) return;
      const html = data.getData("text/html");
      if (html && html.includes("data-tradingview-clip")) {
        e.preventDefault();
        if (!applyTv(html)) setNotice({ tone: "err", text: "To nije Long/Short Position alat." });
        return;
      }
      const files = Array.from(data.files).filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        setScreens((s) => [...s, ...files]);
        return;
      }
      if (isTyping(e.target)) return;
      const url = extractUrl(data.getData("text") ?? "");
      if (url) {
        e.preventDefault();
        setScreens((s) => (s.includes(url) ? s : [...s, url]));
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [applyTv]);

  // ---------- čuvanje ----------
  async function save(andNew: boolean) {
    if (!session) return;
    if (!form.symbol.trim() || entry === null || sl === null) {
      setNotice({ tone: "err", text: "Potrebni su bar simbol, ulaz i SL." });
      return;
    }
    if (result.error && (partialList.length > 0 || outcome)) {
      setNotice({ tone: "err", text: result.error });
      return;
    }
    if (num(form.maxR) !== null && num(form.maxR)! < 0) {
      setNotice({ tone: "err", text: "Max R ne može biti negativan." });
      return;
    }
    if (form.outcome === "manual" && num(form.manualR) === null && result.restPct > 0) {
      setNotice({ tone: "err", text: "Za ručno zatvaranje upiši rezultat u R (npr. 1.5 ili -0.5)." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const payload = {
        strategy_id: form.strategyId || null,
        source: form.source,
        symbol: form.symbol.trim().toUpperCase(),
        exchange: form.exchange.trim() || null,
        timeframe: normalizeTimeframe(form.timeframe) || null,
        direction: form.direction,
        entry_time: form.entryTime ? new Date(form.entryTime).toISOString() : null,
        entry_price: entry,
        sl_price: sl,
        tp_price: tp,
        tick_size: tick,
        rr,
        risk_pct: risk,
        status: outcome ? "closed" : "open",
        outcome,
        result_r: r === null ? null : roundPrice(r),
        partials: partialList,
        max_r: num(form.maxR),
        entry_reason: form.entryReason.trim() || null,
        tp_reason: form.tpReason.trim() || null,
        notes: form.notes.trim() || null,
        tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
        raw: form.raw ?? null,
        updated_at: new Date().toISOString(),
      };

      const query = existing
        ? supabase.from("backtest_trades").update(payload).eq("id", existing.id).select().single()
        : supabase.from("backtest_trades").insert(payload).select().single();
      const { data, error } = await query;
      if (error) throw error;
      let saved = data as BacktestTrade;

      // slike: nove se šalju, uklonjene se brišu iz Storage-a
      const finalList: string[] = [];
      for (const item of screens) {
        if (typeof item === "string") { finalList.push(item); continue; }
        const { blob, ext } = await compressImage(item);
        const path = `${session.user.id}/backtest/${saved.id}/${crypto.randomUUID()}.${ext}`;
        const up = await supabase.storage.from("screenshots").upload(path, blob, { contentType: blob.type || item.type });
        if (up.error) throw up.error;
        finalList.push(path);
      }
      const removed = (existing?.screenshots ?? []).filter((s) => !isLink(s) && !finalList.includes(s));
      if (removed.length) await supabase.storage.from("screenshots").remove(removed);
      if (JSON.stringify(finalList) !== JSON.stringify(saved.screenshots)) {
        const res = await supabase.from("backtest_trades").update({ screenshots: finalList }).eq("id", saved.id).select().single();
        if (res.error) throw res.error;
        saved = res.data as BacktestTrade;
      }

      patchBacktest(saved);
      if (andNew) {
        setForm(emptyForm({
          riskPct: form.riskPct, strategyId: form.strategyId, timeframe: form.timeframe,
          symbol: form.symbol, exchange: form.exchange,
        }));
        setScreens([]);
        setNotice({ tone: "ok", text: `Sačuvano (${saved.symbol}). Kopiraj sledeći alat i nalepi ga.` });
        if (existing) navigate("/backtest/new");
      } else {
        navigate("/backtest");
      }
    } catch (e) {
      setNotice({ tone: "err", text: `Greška: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!existing || !confirm("Trajno obrisati ovaj backtest trejd i njegove slike?")) return;
    const paths = existing.screenshots.filter((s) => !isLink(s));
    if (paths.length) await supabase.storage.from("screenshots").remove(paths);
    const { error } = await supabase.from("backtest_trades").delete().eq("id", existing.id);
    if (error) return setNotice({ tone: "err", text: error.message });
    removeBacktest(existing.id);
    navigate("/backtest");
  }

  if (id && !existing) {
    return <Card><div className="py-10 text-center text-sm text-slate-500">Učitavanje... <Link to="/backtest" className="text-sky-400">Nazad</Link></div></Card>;
  }

  const distText = (d: typeof slDist) => {
    if (!d) return "";
    if (d.pips !== null) return `${fmtNum(d.pips, 1)} pips`;
    if (d.ticks !== null) return `${fmtNum(d.ticks, 0)} tickova (${fmtNum(d.price, 8)})`;
    return `${fmtNum(d.price, 8)} u ceni`;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link to="/backtest" className="text-sm text-slate-400 hover:text-white">← Backtest</Link>
        <h1 className="text-lg font-semibold">{existing ? "Izmena backtest trejda" : "Novi backtest trejd"}</h1>
        {form.source === "tradingview" && <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-xs text-sky-300">iz TradingView-a</span>}
      </div>

      {!existing && (
        <div className="rounded-2xl border border-dashed border-sky-800 bg-sky-950/30 p-4 text-sm text-sky-200">
          U TradingView-u klikni Long/Short Position alat, pritisni <kbd className="rounded bg-slate-800 px-1.5">Ctrl + C</kbd>,
          pa ovde <kbd className="rounded bg-slate-800 px-1.5">Ctrl + V</kbd>. Za sliku: TradingView <i>Copy chart image</i>, pa opet Ctrl + V.
        </div>
      )}

      {notice && (
        <div className={`rounded-lg px-3 py-2 text-sm ${notice.tone === "ok" ? "bg-emerald-950 text-emerald-200" : "bg-rose-950 text-rose-200"}`}>
          {notice.text}
        </div>
      )}

      <Card title="Trejd">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Label text="Simbol">
            <input className={inputClass} value={form.symbol} onChange={(e) => set({ symbol: e.target.value.toUpperCase() })} placeholder="EURUSD" />
          </Label>
          <Label text="Timeframe">
            <select className={inputClass} value={normalizeTimeframe(form.timeframe)} onChange={(e) => set({ timeframe: e.target.value })}>
              <option value="">–</option>
              {timeframes.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
            </select>
          </Label>
          <Label text="Smer">
            <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-slate-700">
              {(["long", "short"] as const).map((d) => (
                <button key={d} type="button" onClick={() => set({ direction: d })}
                  className={`py-2 text-sm font-medium ${form.direction === d
                    ? d === "long" ? "bg-sky-600 text-white" : "bg-amber-600 text-white"
                    : "bg-slate-950 text-slate-400"}`}>
                  {d === "long" ? "Long" : "Short"}
                </button>
              ))}
            </div>
          </Label>
          <Label text="Datum i vreme ulaza">
            <input type="datetime-local" className={inputClass} value={form.entryTime} onChange={(e) => set({ entryTime: e.target.value })} />
          </Label>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Label text="Ulaz">
            <input className={inputClass} inputMode="decimal" value={form.entry} onChange={(e) => set({ entry: e.target.value })} />
          </Label>
          <Label text={`Stop loss${slDist ? ` · ${distText(slDist)}` : ""}`}>
            <input className={inputClass} inputMode="decimal" value={form.sl} onChange={(e) => set({ sl: e.target.value })} />
          </Label>
          <Label text={`Take profit${tpDist ? ` · ${distText(tpDist)}` : ""}`}>
            <input className={inputClass} inputMode="decimal" value={form.tp} onChange={(e) => set({ tp: e.target.value })} />
          </Label>
          <Label text="Razlog za TP">
            <input className={inputClass} value={form.tpReason} onChange={(e) => set({ tpReason: e.target.value })} placeholder="npr. prethodni high, 4h FVG" />
          </Label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          <span>R:R <b className="tabular-nums">{rr !== null ? `1 : ${fmtNum(rr)}` : "–"}</b></span>
          {form.tickSize && <span className="text-xs text-slate-500">tick {form.tickSize}</span>}
          {warning && <span className="text-amber-300">⚠ {warning}</span>}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Label text="Rizik %">
            <input className={inputClass} inputMode="decimal" value={form.riskPct} onChange={(e) => set({ riskPct: e.target.value })} />
          </Label>
          <Label text="Strategija" className="md:col-span-2">
            <div className="flex gap-2">
              <select className={inputClass} value={form.strategyId} onChange={(e) => set({ strategyId: e.target.value })}>
                <option value="">– bez strategije –</option>
                {strategyOptions.map((s) => <option key={s.id} value={s.id}>{s.name}{s.archived ? " (arhivirana)" : ""}</option>)}
              </select>
              <Link to="/backtest/settings" className={`${btnSecondary} whitespace-nowrap`}>Uredi</Link>
            </div>
          </Label>
          <Label text="Tagovi (zarez)">
            <input className={inputClass} value={form.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="A+, London" />
          </Label>
        </div>

        <Label text="Razlog ulaska" className="mt-3">
          <textarea className={`${inputClass} min-h-20`} value={form.entryReason} onChange={(e) => set({ entryReason: e.target.value })}
            placeholder="Šta si video: struktura, likvidnost, potvrda..." />
        </Label>
      </Card>

      <Card title="Ishod">
        <div className="flex flex-wrap gap-2">
          {(["open", "tp", "sl", "be", "manual"] as const).map((o) => (
            <button key={o} type="button" onClick={() => set({ outcome: o })}
              className={`rounded-lg border px-3 py-1.5 text-sm ${form.outcome === o
                ? o === "tp" ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                  : o === "sl" ? "border-rose-500 bg-rose-500/20 text-rose-200"
                    : "border-sky-500 bg-sky-500/20 text-sky-200"
                : "border-slate-700 text-slate-400"}`}>
              {o === "open" ? "Još otvoren" : o === "manual" ? "Ručno zatvoren" : OUTCOME_LABELS[o]}
            </button>
          ))}
          {form.outcome === "manual" && (
            <input className={`${inputClass} w-40`} inputMode="decimal" value={form.manualR}
              onChange={(e) => set({ manualR: e.target.value })}
              placeholder={form.partials.length ? "ostatak na R, npr. 5" : "R, npr. 1.5"} />
          )}
        </div>

        <div className="mt-4 rounded-lg border border-slate-800 p-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">Partials</span>
            <span className="text-xs text-slate-500">na kom R si zatvorio koji deo pozicije</span>
            <button type="button" className={`${btnSecondary} ml-auto px-2 py-1 text-xs`}
              onClick={() => set({ partials: [...form.partials, { r: "", pct: "" }] })}>+ Partial</button>
          </div>
          {form.partials.map((p, i) => (
            <div key={i} className="mt-2 flex items-center gap-2 text-sm">
              <span className="w-16 text-xs text-slate-400">Partial {i + 1}</span>
              <input className={`${inputClass} w-24`} inputMode="decimal" value={p.r} placeholder="R"
                onChange={(e) => set({ partials: form.partials.map((x, j) => (j === i ? { ...x, r: e.target.value } : x)) })} />
              <span className="text-slate-500">R</span>
              <input className={`${inputClass} w-24`} inputMode="decimal" value={p.pct} placeholder="%"
                onChange={(e) => set({ partials: form.partials.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)) })} />
              <span className="text-slate-500">%</span>
              <button type="button" className="ml-1 text-slate-500 hover:text-rose-400" aria-label="Ukloni partial"
                onClick={() => set({ partials: form.partials.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          {form.partials.length > 0 && (
            <div className="mt-2 text-xs text-slate-400">
              Ostatak pozicije: <b className="text-slate-200">{fmtNum(result.restPct, 2)}%</b>, zatvara se po ishodu gore
              {result.realized !== 0 && <> · već ostvareno partialima <b className="text-slate-200">{fmtRValue(result.realized)}</b></>}
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-400">Max R</span>
          <input className={`${inputClass} w-24`} inputMode="decimal" value={form.maxR} placeholder="npr. 6"
            onChange={(e) => set({ maxR: e.target.value })} />
          <span className="text-xs text-slate-500">koliko je trejd najdalje otišao u tvoju korist (ne ulazi u profit)</span>
        </div>

        <div className="mt-3 text-sm">
          {result.error && (partialList.length > 0 || outcome) ? <span className="text-amber-300">⚠ {result.error}</span>
            : r === null ? <span className="text-slate-500">Rezultat se računa kad označiš ishod.</span> : (
            <div>
              {result.parts.length > 1 && (
                <div className="mb-1 text-xs text-slate-400">
                  {result.parts.map((p) => `${fmtNum(p.pct, 2)}% na ${fmtNum(p.r, 2)}R = ${fmtRValue(p.contribution)}`).join("  +  ")}
                </div>
              )}
              <span>Rezultat: <b className={r > 0 ? "text-emerald-400" : r < 0 ? "text-rose-400" : "text-slate-300"}>{fmtRValue(r)}</b>
                {pct !== null && <span className="text-slate-400"> = {pct > 0 ? "+" : ""}{fmtNum(pct, 2)}% naloga</span>}</span>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <ScreenshotEditor items={screens} onChange={setScreens} />
        <Label text="Beleške" className="mt-4">
          <textarea className={`${inputClass} min-h-20`} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Label>
      </Card>

      <div className="flex flex-wrap gap-2">
        <button className={btnPrimary} disabled={busy} onClick={() => save(false)}>{busy ? "Čuvam..." : "Sačuvaj"}</button>
        <button className={btnSecondary} disabled={busy} onClick={() => save(true)}>Sačuvaj i novi</button>
        <Link to="/backtest" className={btnSecondary}>Otkaži</Link>
        {existing && <button className={`${btnDanger} ml-auto`} onClick={remove}>Obriši</button>}
      </div>
    </div>
  );
}
