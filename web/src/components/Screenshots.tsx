import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import type { Trade } from "../lib/types";
import {
  STORAGE_LIMIT_BYTES, compressImage, extractUrl, fmtBytes, isLink, linkToImageUrl,
} from "../lib/images";
import { Card, Empty, ProgressBar, btnDanger, btnPrimary, btnSecondary, inputClass } from "./ui";

function isTypingTarget(el: EventTarget | null) {
  return el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

export default function Screenshots({ trade, userId, onSaved }: {
  trade: Trade; userId: string; onSaved: (t: Trade) => void;
}) {
  const [signed, setSigned] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [usage, setUsage] = useState<number | null>(null);
  const [showLink, setShowLink] = useState(false);
  const [linkText, setLinkText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadUsage = useCallback(() => {
    supabase.rpc("storage_usage").then(({ data, error }) => {
      if (!error && data !== null) setUsage(Number(data));
    });
  }, []);
  useEffect(loadUsage, [loadUsage]);

  // privremeni linkovi (1h) za slike iz Storage-a
  useEffect(() => {
    const paths = trade.screenshots.filter((s) => !isLink(s));
    if (!paths.length) return setSigned({});
    supabase.storage.from("screenshots").createSignedUrls(paths, 3600).then(({ data }) => {
      const map: Record<string, string> = {};
      data?.forEach((d) => { if (d.path && d.signedUrl) map[d.path] = d.signedUrl; });
      setSigned(map);
    });
  }, [trade.screenshots]);

  const persist = useCallback(async (list: string[]) => {
    const { data, error } = await supabase.from("trades")
      .update({ screenshots: list, updated_at: new Date().toISOString() })
      .eq("id", trade.id).select().single();
    if (error) throw error;
    onSaved(data as Trade);
  }, [trade.id, onSaved]);

  const uploadFiles = useCallback(async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    setError(null);
    setBusy("Šaljem sliku...");
    try {
      const added: string[] = [];
      for (const file of images) {
        const { blob, ext } = await compressImage(file);
        const path = `${userId}/${trade.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from("screenshots")
          .upload(path, blob, { contentType: blob.type || file.type });
        if (error) throw error;
        added.push(path);
      }
      await persist([...trade.screenshots, ...added]);
      loadUsage();
    } catch (e) {
      setError(`Upload nije uspeo: ${e instanceof Error ? e.message : e}`);
    }
    setBusy(null);
  }, [userId, trade.id, trade.screenshots, persist, loadUsage]);

  const addLink = useCallback(async (raw: string) => {
    const url = extractUrl(raw.trim());
    if (!url) return setError("To nije ispravan link.");
    if (trade.screenshots.includes(url)) return setError("Ovaj link je već dodat.");
    setError(null);
    setBusy("Čuvam link...");
    try {
      await persist([...trade.screenshots, url]);
      setLinkText("");
      setShowLink(false);
    } catch (e) {
      setError(`Greška: ${e instanceof Error ? e.message : e}`);
    }
    setBusy(null);
  }, [trade.screenshots, persist]);

  // Ctrl+V bilo gde na stranici trejda: slika -> upload, TradingView/link -> link
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (busy) return;
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        uploadFiles(files);
        return;
      }
      if (isTypingTarget(e.target)) return; // običan tekst u beleške ide normalno
      const url = extractUrl(e.clipboardData?.getData("text") ?? "");
      if (url) {
        e.preventDefault();
        addLink(url);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [busy, uploadFiles, addLink]);

  async function remove(entry: string) {
    if (!confirm(isLink(entry) ? "Ukloniti ovaj link?" : "Obrisati ovu sliku?")) return;
    try {
      if (!isLink(entry)) await supabase.storage.from("screenshots").remove([entry]);
      await persist(trade.screenshots.filter((s) => s !== entry));
      if (!isLink(entry)) loadUsage();
    } catch (e) {
      setError(`Greška: ${e instanceof Error ? e.message : e}`);
    }
  }

  function submitLink(e: FormEvent) {
    e.preventDefault();
    addLink(linkText);
  }

  const usedRatio = usage !== null ? usage / STORAGE_LIMIT_BYTES : 0;

  return (
    <Card title="Screenshotovi"
      action={
        <div className="flex gap-2">
          <button className={`${btnSecondary} py-1`} onClick={() => setShowLink(!showLink)}>+ Link</button>
          <label className={`${btnSecondary} cursor-pointer py-1`}>
            + Slika
            <input type="file" accept="image/*" multiple className="hidden" disabled={!!busy}
              onChange={(e) => { uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          </label>
        </div>
      }>
      {showLink && (
        <form onSubmit={submitLink} className="mb-3 flex gap-2">
          <input className={inputClass} autoFocus value={linkText} onChange={(e) => setLinkText(e.target.value)}
            placeholder="https://www.tradingview.com/x/..." />
          <button className={btnPrimary} disabled={!!busy || !linkText.trim()}>Dodaj</button>
        </form>
      )}

      {busy && <div className="mb-3 text-sm text-sky-300">{busy}</div>}
      {error && <div className="mb-3 text-sm text-rose-400">{error}</div>}

      {trade.screenshots.length === 0 ? (
        <Empty>
          Nalepi sliku ili TradingView link sa <kbd className="rounded bg-slate-800 px-1.5 py-0.5 text-xs">Ctrl + V</kbd>,
          ili koristi dugmad gore.
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {trade.screenshots.map((entry) => {
            const link = isLink(entry);
            const src = link ? linkToImageUrl(entry) : signed[entry];
            const href = link ? entry : signed[entry];
            return (
              <div key={entry} className="overflow-hidden rounded-lg border border-slate-800">
                {src ? (
                  <a href={href} target="_blank" rel="noreferrer">
                    <img src={src} alt="" className="w-full" loading="lazy" referrerPolicy="no-referrer" />
                  </a>
                ) : link ? (
                  <a href={entry} target="_blank" rel="noreferrer" className="block break-all p-3 text-sm text-sky-400">{entry}</a>
                ) : (
                  <div className="h-40 animate-pulse bg-slate-800" />
                )}
                <div className="flex items-center justify-between gap-2 p-1.5 text-xs text-slate-500">
                  <span>{link ? (entry.includes("tradingview.com") ? "TradingView link" : "Link") : "Sačuvana slika"}</span>
                  <button className={`${btnDanger} px-2 py-0.5 text-xs`} onClick={() => remove(entry)}>
                    {link ? "Ukloni" : "Obriši"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {usage !== null && (
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-xs text-slate-500">
            <span>Prostor za slike</span>
            <span>{fmtBytes(usage)} od 1 GB</span>
          </div>
          <ProgressBar value={usedRatio} tone={usedRatio > 0.9 ? "red" : usedRatio > 0.7 ? "amber" : "green"} />
        </div>
      )}
    </Card>
  );
}
