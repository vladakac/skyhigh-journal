const LOCALE = "sr-Latn-RS";

export function fmtMoney(value: number | null | undefined, currency?: string | null): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  const n = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  return currency ? `${n} ${currency}` : n;
}

export function fmtSigned(value: number | null | undefined, currency?: string | null): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  return (value > 0 ? "+" : "") + fmtMoney(value, currency);
}

export function fmtNum(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits }).format(value);
}

export function fmtPrice(value: number | null | undefined): string {
  if (value === null || value === undefined) return "–";
  return String(Number(value.toPrecision(10)));
}

export function fmtPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return `${fmtNum(value * 100, digits)}%`;
}

export function fmtR(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return `${value > 0 ? "+" : ""}${fmtNum(value, 2)}R`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleString(LOCALE, {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleDateString(LOCALE, { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function fmtDuration(fromIso: string | null, toIso: string | null): string {
  if (!fromIso) return "–";
  const ms = (toIso ? new Date(toIso).getTime() : Date.now()) - new Date(fromIso).getTime();
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h}h ${min % 60}min`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return "nikad";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `pre ${Math.max(s, 0)} s`;
  if (s < 3600) return `pre ${Math.round(s / 60)} min`;
  if (s < 86400) return `pre ${Math.round(s / 3600)} h`;
  return `pre ${Math.round(s / 86400)} d`;
}

/** Lokalni datum (YYYY-MM-DD) u zoni browsera */
export function localDayKey(iso: string): string {
  const d = new Date(iso);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export const pnlClass = (v: number | null | undefined) =>
  !v ? "text-slate-300" : v > 0 ? "text-emerald-400" : "text-rose-400";

/** Srpska množina: 1 trejd, 2-4 trejda, 5+ trejdova (11-14 trejdova) */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export const trejdova = (n: number) => `${n} ${plural(n, "trejd", "trejda", "trejdova")}`;

/** Prvo slovo veliko, ostalo kako jeste (npr. "ponedeljak, 7. decembar" -> "Ponedeljak, 7. decembar") */
export const capitalizeFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);