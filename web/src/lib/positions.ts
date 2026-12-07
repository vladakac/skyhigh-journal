/**
 * MT4 partiali -> jedna pozicija.
 *
 * Kad u MT4 delimično zatvoriš poziciju, zatvoreni deo ostaje pod originalnim ticketom
 * (sa zatvorenim lotovima), a ostatak dobija NOVI ticket sa istim vremenom i cenom ulaza.
 * Zato se delovi povezuju po: nalog + simbol + smer + vreme ulaza + cena ulaza.
 * (Komentari "to #" / "from #" nisu pouzdani: FTMO ih prepisuje u "[sl]" / "[tp]".)
 *
 * Ostvaren R pozicije = zbir doprinosa delova: neto P&L dela / rizik cele pozicije.
 * Npr. 50% na 3R + 50% na 5R = 1,5R + 2,5R = 4R.
 */
import type { Trade } from "./types.ts";

export interface LegInfo {
  leg: Trade;
  /** % cele pozicije */
  pct: number;
  /** na kom R (po ceni) je deo zatvoren; null ako nema početnog SL-a ili je deo još otvoren */
  exitR: number | null;
  /** doprinos ukupnom R: neto P&L dela / rizik pozicije */
  contribution: number | null;
}

const isPos = (t: Trade) => t.type === "buy" || t.type === "sell";
const keyOf = (t: Trade) => `${t.account_id}|${t.symbol}|${t.type}|${t.open_time}|${t.open_price}`;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Novac po jedinici cene za 1 lot, iz bilo kog zatvorenog dela (ne treba tick value) */
function moneyPerPricePerLot(legs: Trade[]): number | null {
  for (const l of legs) {
    if (l.status !== "closed" || !l.lots || !l.open_price || !l.close_price || l.close_price === l.open_price || !l.profit) continue;
    return Math.abs(l.profit / (l.close_price - l.open_price)) / l.lots;
  }
  return null;
}

/** Spaja delove iste pozicije; pojedinačni trejdovi ostaju isti (uz max R ako ga ima) */
export function buildPositions(trades: Trade[]): Trade[] {
  const groups = new Map<string, Trade[]>();
  const out: Trade[] = [];
  for (const t of trades) {
    if (!isPos(t) || !t.open_time || t.open_price === null) { out.push(t); continue; }
    const k = keyOf(t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }
  for (const legs of groups.values()) {
    out.push(legs.length === 1 ? withMaxR(legs[0]) : mergeLegs(legs));
  }
  return out;
}

function withMaxR(t: Trade): Trade {
  const maxR = t.max_profit !== null && t.initial_risk ? round2(t.max_profit / t.initial_risk) : null;
  return { ...t, max_r: maxR !== null && maxR > 0 ? maxR : null };
}

function mergeLegs(rawLegs: Trade[]): Trade {
  // originalni ticket je najmanji; ostatak (otvoren) ide na kraj
  const byTicket = [...rawLegs].sort((a, b) => a.ticket - b.ticket);
  const original = byTicket[0];
  const legs = [...rawLegs].sort((a, b) => {
    if (a.status !== b.status) return a.status === "open" ? 1 : -1;
    return (a.close_time ?? "").localeCompare(b.close_time ?? "") || a.ticket - b.ticket;
  });
  const latest = legs[legs.length - 1];
  const totalLots = round2(legs.reduce((s, l) => s + (l.lots ?? 0), 0));
  const open = legs.some((l) => l.status === "open");
  const closedLegs = legs.filter((l) => l.status === "closed");
  const sum = (f: (l: Trade) => number) => round2(legs.reduce((s, l) => s + f(l), 0));

  const closedLots = closedLegs.reduce((s, l) => s + (l.lots ?? 0), 0);
  const avgClose = closedLots
    ? closedLegs.reduce((s, l) => s + (l.close_price ?? 0) * (l.lots ?? 0), 0) / closedLots
    : null;

  // početni SL: ručni ili prvi zabeležen na originalnom delu
  const initialSl = original.initial_sl ?? legs.find((l) => l.initial_sl !== null)?.initial_sl ?? null;
  const entry = original.open_price!;
  const slOk = initialSl !== null && (original.type === "buy" ? initialSl < entry : initialSl > entry);
  const mpp = moneyPerPricePerLot(legs);
  const risk = slOk && mpp ? round2(Math.abs(entry - initialSl!) * mpp * totalLots) : null;

  // max R: najveći floating plus nekog dela, preračunat na celu poziciju
  let maxR: number | null = null;
  if (risk) {
    for (const l of legs) {
      if (l.max_profit === null || !l.lots) continue;
      const r = l.max_profit / (risk * (l.lots / totalLots));
      if (r > 0 && (maxR === null || r > maxR)) maxR = round2(r);
    }
  }

  return {
    ...original,
    lots: totalLots,
    status: open ? "open" : "closed",
    close_time: open ? null : legs.reduce((m, l) => ((l.close_time ?? "") > m ? l.close_time ?? m : m), ""),
    close_price: avgClose !== null ? Number(avgClose.toPrecision(10)) : null,
    sl: latest.sl,
    tp: latest.tp,
    initial_sl: initialSl,
    initial_risk: risk,
    risk_estimated: risk !== null && !original.initial_sl_manual,
    profit: sum((l) => l.profit),
    swap: sum((l) => l.swap),
    commission: sum((l) => l.commission),
    net_profit: sum((l) => l.net_profit),
    min_profit: null,
    max_profit: null,
    max_r: maxR,
    legs,
  };
}

/** Detalji delova za prikaz: % pozicije, na kom R je deo zatvoren i koliko doprinosi ukupnom R */
export function legInfo(position: Trade): LegInfo[] {
  const legs = position.legs ?? [];
  const total = position.lots ?? 0;
  const entry = position.open_price ?? 0;
  const slDist = position.initial_sl !== null ? Math.abs(entry - position.initial_sl) : 0;
  const dir = position.type === "buy" ? 1 : -1;
  return legs.map((leg) => ({
    leg,
    pct: total ? round2(((leg.lots ?? 0) / total) * 100) : 0,
    exitR: leg.status === "closed" && slDist && leg.close_price !== null
      ? round2((dir * (leg.close_price - entry)) / slDist)
      : null,
    contribution: position.initial_risk ? round2(leg.net_profit / position.initial_risk) : null,
  }));
}
