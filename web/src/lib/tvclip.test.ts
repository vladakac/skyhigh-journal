// Pokretanje: node src/lib/tvclip.test.ts   (iz foldera web)
import assert from "node:assert/strict";
import { parseTvPosition } from "./tvclip.ts";
import { distance, forexPipSize, normalizeTimeframe, sortTimeframes } from "./instrument.ts";

const enc = (o: unknown) => JSON.stringify(o).replace(/"/g, "&#34;");
const clipHtml = (type: string, state: object, points: object[]) =>
  `<html><body><!--StartFragment--><meta charset="utf-8"><span data-tradingview-clip="${enc({
    sources: [{ type: "drawing", source: { type, state, points } }],
    title: "position",
  })}">position</span><!--EndFragment--></body></html>`;

// 1) Pravi primer korisnika: EURGBP long, 15m, SL/TP 98 tickova, rizik 0.5% od 100k
const eurgbp = parseTvPosition(clipHtml("LineToolRiskRewardLong", {
  riskDisplayMode: "percents", accountSize: 100000, risk: 0.5, interval: "15", symbol: "OANDA:EURGBP",
  stopLevel: 98, profitLevel: 98, qty: 510204.08163266303, entryPointCurrencyRate: 1,
}, [{ time_t: 1795508100, offset: 0, price: 0.83882, interval: "15" }]));
assert.ok(eurgbp);
assert.equal(eurgbp.direction, "long");
assert.equal(eurgbp.symbol, "EURGBP");
assert.equal(eurgbp.exchange, "OANDA");
assert.equal(eurgbp.timeframe, "15m");
assert.equal(eurgbp.tickSize, 0.00001);
assert.equal(eurgbp.slPrice, 0.83784);
assert.equal(eurgbp.tpPrice, 0.8398);
assert.equal(eurgbp.rr, 1);
assert.equal(eurgbp.riskPct, 0.5);
assert.equal(eurgbp.entryTime?.toISOString(), new Date(1795508100 * 1000).toISOString());
assert.equal(distance("EURGBP", eurgbp.entryPrice, eurgbp.slPrice).pips, 9.8);

// 2) Short na zlatu, 4h, tick 0.01, RR 1:3
const gold = parseTvPosition(clipHtml("LineToolRiskRewardShort", {
  riskDisplayMode: "percents", accountSize: 100000, risk: 1, interval: "240", symbol: "OANDA:XAUUSD",
  stopLevel: 1500, profitLevel: 4500, qty: 1000 / (1500 * 0.01), entryPointCurrencyRate: 1,
}, [{ time_t: 1795508100, price: 2650.5 }]));
assert.ok(gold);
assert.equal(gold.direction, "short");
assert.equal(gold.timeframe, "4h");
assert.equal(gold.tickSize, 0.01);
assert.equal(gold.slPrice, 2665.5);
assert.equal(gold.tpPrice, 2605.5);
assert.equal(gold.rr, 3);
assert.equal(forexPipSize("XAUUSD"), null);

// 3) Indeks bez podataka o riziku: tick iz decimala cene
const nas = parseTvPosition(clipHtml("LineToolRiskRewardLong", {
  interval: "D", symbol: "CAPITALCOM:US100", stopLevel: 2000, profitLevel: 5000,
}, [{ time_t: 1795508100, price: 21000.25 }]));
assert.ok(nas);
assert.equal(nas.timeframe, "1D");
assert.equal(nas.tickSize, 0.01);
assert.equal(nas.slPrice, 20980.25);
assert.equal(nas.riskPct, null);

// 4) USDJPY pip
assert.equal(forexPipSize("USDJPY"), 0.01);
assert.equal(distance("USDJPY", 150.123, 149.923).pips, 20);

// 5) Nije TradingView alat
assert.equal(parseTvPosition("<b>nešto drugo</b>"), null);
assert.equal(parseTvPosition(clipHtml("LineToolTrendLine", {}, [{ price: 1 }])), null);

// 6) Timeframe-ovi
assert.equal(normalizeTimeframe("60"), "1h");
assert.equal(normalizeTimeframe("1W"), "1W");
assert.equal(normalizeTimeframe("30S"), "30s");
assert.deepEqual(sortTimeframes(["4h", "15", "1D", "1m", "15m"]), ["1m", "15m", "4h", "1D"]);

console.log("tvclip: svi testovi prošli");
