import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { isLink, linkToImageUrl } from "../lib/images";
import { btnDanger, btnPrimary, btnSecondary, inputClass } from "./ui";

/** Stavka: postojeći zapis (putanja u Storage-u ili link) ili novi fajl koji se šalje pri čuvanju */
export type ScreenshotItem = string | File;

/**
 * Uređivač screenshotova za formu: ništa se ne šalje dok se forma ne sačuva.
 * Lepljenje (Ctrl+V) rešava stranica koja ga koristi i poziva onChange.
 */
export default function ScreenshotEditor({ items, onChange }: {
  items: ScreenshotItem[]; onChange: (items: ScreenshotItem[]) => void;
}) {
  const [signed, setSigned] = useState<Record<string, string>>({});
  const [showLink, setShowLink] = useState(false);
  const [linkText, setLinkText] = useState("");

  const storedPaths = useMemo(
    () => items.filter((i): i is string => typeof i === "string" && !isLink(i)),
    [items],
  );
  useEffect(() => {
    if (!storedPaths.length) return;
    supabase.storage.from("screenshots").createSignedUrls(storedPaths, 3600).then(({ data }) => {
      const map: Record<string, string> = {};
      data?.forEach((d) => { if (d.path && d.signedUrl) map[d.path] = d.signedUrl; });
      setSigned(map);
    });
  }, [storedPaths]);

  const previews = useMemo(
    () => new Map(items.filter((i): i is File => i instanceof File).map((f) => [f, URL.createObjectURL(f)])),
    [items],
  );
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  function addLink(e: FormEvent) {
    e.preventDefault();
    const url = linkText.trim();
    if (!/^https?:\/\//i.test(url) || items.includes(url)) return;
    onChange([...items, url]);
    setLinkText("");
    setShowLink(false);
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-xs text-slate-400">Screenshotovi</span>
        <button type="button" className={`${btnSecondary} px-2 py-1 text-xs`} onClick={() => setShowLink(!showLink)}>+ Link</button>
        <label className={`${btnSecondary} cursor-pointer px-2 py-1 text-xs`}>
          + Slika
          <input type="file" accept="image/*" multiple className="hidden"
            onChange={(e) => { onChange([...items, ...Array.from(e.target.files ?? [])]); e.target.value = ""; }} />
        </label>
        <span className="text-xs text-slate-500">ili nalepi sliku / link sa Ctrl + V</span>
      </div>

      {showLink && (
        <div className="mb-2 flex gap-2">
          <input className={inputClass} autoFocus value={linkText} onChange={(e) => setLinkText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") addLink(e); }}
            placeholder="https://www.tradingview.com/x/..." />
          <button type="button" className={btnPrimary} onClick={addLink}>Dodaj</button>
        </div>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
          {items.map((item, i) => {
            const src = item instanceof File ? previews.get(item)
              : isLink(item) ? linkToImageUrl(item) : signed[item];
            return (
              <div key={item instanceof File ? `f${i}-${item.name}` : item} className="overflow-hidden rounded-lg border border-slate-800">
                {src ? <img src={src} alt="" className="aspect-video w-full object-cover" referrerPolicy="no-referrer" />
                  : typeof item === "string" && isLink(item)
                    ? <div className="aspect-video break-all p-2 text-xs text-sky-400">{item}</div>
                    : <div className="aspect-video animate-pulse bg-slate-800" />}
                <div className="flex items-center justify-between p-1 text-[11px] text-slate-500">
                  <span>{item instanceof File ? "novo" : isLink(item) ? "link" : "sačuvano"}</span>
                  <button type="button" className={`${btnDanger} px-1.5 py-0 text-[11px]`}
                    onClick={() => onChange(items.filter((_, j) => j !== i))}>Ukloni</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
