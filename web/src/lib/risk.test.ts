// Pokretanje: node src/lib/risk.test.ts   (iz foldera web)
import assert from "node:assert/strict";
import { riskFromInitialSl } from "./risk.ts";
import { normalizeTrade, rMultiple, type Trade } from "./types.ts";

const t = (o: Partial<Trade>) => ({ type: "sell", open_price: 0.835, close_price: 0.8331, profit: 191.69, ...o }) as Trade;

// EURGBP SELL: 1.3 lota, ulaz 0.83500, izlaz 0.83310 (+19 pips = 191.69) -> ~10.09 po pipu
// početni SL 0.83650 (15 pips) -> rizik ~151.33, R ~ +1.27
let r = riskFromInitialSl(t({}), 0.8365);
assert.ok("risk" in r);
assert.equal(r.risk, 151.33);

// BUY gubitnik: ulaz 100, izlaz 98, profit -200 -> 100 po jedinici cene; SL 97 -> rizik 300
r = riskFromInitialSl(t({ type: "buy", open_price: 100, close_price: 98, profit: -200 }), 97);
assert.ok("risk" in r);
assert.equal(r.risk, 300);

// pogrešna strana
assert.ok("error" in riskFromInitialSl(t({}), 0.83));
assert.ok("error" in riskFromInitialSl(t({ type: "buy", open_price: 100, close_price: 98, profit: -200 }), 101));
// zatvoren na ulazu -> ne može
assert.ok("error" in riskFromInitialSl(t({ close_price: 0.835, profit: 0 }), 0.8365));

// --- Automatski rizik iz SL-a koji je zabeležio EA (normalizeTrade) ---
const row = (o: Partial<Trade>) => ({
  id: 15, type: "buy", status: "closed", open_price: 1.96108, close_price: 1.95903,
  profit: -46.6, swap: 0, commission: -1.57, net_profit: -48.17,
  initial_sl: 1.95901, initial_risk: null, sl: 1.95901, tags: [], screenshots: [], ...o,
}) as Trade;

// Pravi trejd #15 (GBPAUD BUY, zatvoren na SL-u): rizik 47,05 -> -1,02R
let n = normalizeTrade(row({}));
assert.equal(n.risk_estimated, true);
assert.equal(n.initial_risk, 47.05);
assert.equal(Math.round(rMultiple(n)! * 100) / 100, -1.02);

// Rizik od EA-a ima prednost i ne menja se
n = normalizeTrade(row({ initial_risk: 50 }));
assert.equal(n.risk_estimated, false);
assert.equal(n.initial_risk, 50);

// SL na strani profita (pomeren na BE/profit) -> ne procenjuje se, trejd ostaje bez R
n = normalizeTrade(row({ initial_sl: 1.962 }));
assert.equal(n.risk_estimated, false);
assert.equal(n.initial_risk, null);

// SL pomeren skoro do ulaza (kao #14): gubitak 205 pipova "prema" SL-u od 2 pipa -> ne procenjuje se
n = normalizeTrade(row({ open_price: 1.96108, close_price: 1.95903, initial_sl: 1.96106, sl: 1.96106 }));
assert.equal(n.risk_estimated, false);
assert.equal(n.initial_risk, null);

// Malo proklizavanje preko SL-a (do 1,5x) je u redu
n = normalizeTrade(row({ open_price: 1.96108, close_price: 1.95900, initial_sl: 1.95950, sl: 1.95950 }));
assert.equal(n.risk_estimated, true);

// Bez zabeleženog SL-a -> bez R
n = normalizeTrade(row({ initial_sl: null }));
assert.equal(n.initial_risk, null);

// Otvoren trejd se ne procenjuje (nema izlaznu cenu)
n = normalizeTrade(row({ status: "open", close_price: null }));
assert.equal(n.risk_estimated, false);

console.log("risk: svi testovi prošli");
