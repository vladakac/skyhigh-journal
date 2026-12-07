// Pokretanje: node src/lib/positions.test.ts   (iz foldera web)
import assert from "node:assert/strict";
import { buildPositions, legInfo } from "./positions.ts";
import { normalizeTrade, rMultiple, type Trade } from "./types.ts";

const base = {
  account_id: "a", user_id: "u", type: "buy", symbol: "EURUSD", open_time: "2026-12-01T10:00:00+00:00",
  open_price: 1.1, sl: 1.1, tp: null, initial_sl: null, initial_risk: null, swap: 0, commission: 0,
  min_profit: null, max_profit: null, tags: [], screenshots: [], comment: "[tp]",
};
const leg = (o: Partial<Trade>) => normalizeTrade({ ...base, ...o } as Trade);

// Pozicija 1 lot, SL 50 pipa (1.0950). 10 USD po pipu po lotu.
// Partial: 0,5 lota na 1.1150 (3R) = +75; ostatak 0,5 lota na 1.1250 (5R) = +125.
const original = leg({ id: 1, ticket: 1001, lots: 0.5, status: "closed", close_time: "2026-12-01T12:00:00+00:00", close_price: 1.115, profit: 75, net_profit: 75, initial_sl: 1.095, max_profit: 150 });
const rest = leg({ id: 2, ticket: 1002, lots: 0.5, status: "closed", close_time: "2026-12-01T15:00:00+00:00", close_price: 1.125, profit: 125, net_profit: 125, initial_sl: 1.1, max_profit: 140 });
const other = leg({ id: 3, ticket: 1003, lots: 1, status: "closed", open_time: "2026-12-02T10:00:00+00:00", close_price: 1.09, close_time: "2026-12-02T11:00:00+00:00", profit: -100, net_profit: -100, initial_sl: 1.09, initial_risk: 100, max_profit: 30 });

const positions = buildPositions([rest, original, other]);
assert.equal(positions.length, 2, "dva dela iste pozicije se spajaju u jednu");

const p = positions.find((x) => x.legs)!;
assert.equal(p.id, 1, "pozicija nosi id originalnog ticketa (tu su beleške)");
assert.equal(p.lots, 1);
assert.equal(p.net_profit, 200);
assert.equal(p.status, "closed");
assert.equal(p.close_time, "2026-12-01T15:00:00+00:00");
assert.equal(p.initial_sl, 1.095, "početni SL sa originalnog ticketa, ne pomeren SL ostatka");
assert.equal(p.initial_risk, 50);
assert.equal(rMultiple(p), 4, "1,5R + 2,5R = 4R");

const info = legInfo(p);
assert.deepEqual(info.map((i) => [i.pct, i.exitR, i.contribution]), [[50, 3, 1.5], [50, 5, 2.5]]);

// max R: najveći floating plus dela preračunat na celu poziciju (150 na pola pozicije = 300 na celu = 6R)
assert.equal(p.max_r, 6);

// Pojedinačni trejd: max R = max_profit / rizik
const single = positions.find((x) => x.id === 3)!;
assert.equal(single.legs, undefined);
assert.equal(single.max_r, 0.3);

// Ostatak još otvoren -> pozicija otvorena
const openRest = leg({ ...rest, status: "open", close_time: null, close_price: null, profit: 40, net_profit: 40 } as Partial<Trade>);
const p2 = buildPositions([original, openRest]).find((x) => x.legs)!;
assert.equal(p2.status, "open");
assert.equal(legInfo(p2)[1].exitR, null);

console.log("positions: svi testovi prošli");
