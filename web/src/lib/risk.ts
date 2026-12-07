import type { Trade } from "./types.ts";

/**
 * Novac u riziku za ručno upisan početni SL.
 * Vrednost pomeraja cene se izvodi iz samog trejda: profit / (izlaz - ulaz),
 * pa ne trebaju tick value ni veličina ugovora (radi za forex, indekse, zlato...).
 */
export function riskFromInitialSl(trade: Trade, sl: number): { risk: number } | { error: string } {
  const open = trade.open_price;
  const close = trade.close_price;
  if (!open || !Number.isFinite(sl) || sl <= 0) return { error: "Upiši ispravnu cenu SL-a." };
  if (trade.type === "buy" && sl >= open) return { error: "Za BUY, početni SL mora biti ispod ulaza." };
  if (trade.type === "sell" && sl <= open) return { error: "Za SELL, početni SL mora biti iznad ulaza." };
  if (!close || close === open || !trade.profit) {
    return { error: "Rizik ne može da se izračuna jer je trejd zatvoren na ulaznoj ceni." };
  }
  const moneyPerPrice = Math.abs(trade.profit / (close - open));
  return { risk: Math.round(Math.abs(open - sl) * moneyPerPrice * 100) / 100 };
}
