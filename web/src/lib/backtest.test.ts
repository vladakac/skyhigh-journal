// Pokretanje: node src/lib/backtest.test.ts   (iz foldera web)
import assert from "node:assert/strict";
import { backtestResult } from "./backtest.ts";

// Primer: 50% na 3R, ostatak (50%) zatvoren ručno na 5R -> 1,5R + 2,5R = 4R
let r = backtestResult([{ r: 3, pct: 50 }], "manual", 4, 5);
assert.equal(r.total, 4);
assert.deepEqual(r.parts.map((p) => p.contribution), [1.5, 2.5]);
assert.equal(r.restPct, 50);

// 50% na 1R, ostatak na BE -> 0,5R
assert.equal(backtestResult([{ r: 1, pct: 50 }], "be", 3, null).total, 0.5);
// 50% na 1R, ostatak na SL -> 0,5 - 0,5 = 0R
assert.equal(backtestResult([{ r: 1, pct: 50 }], "sl", 3, null).total, 0);
// 50% na 2R, 25% na 3R, ostatak 25% na TP (R:R 4) -> 1 + 0,75 + 1 = 2,75R
assert.equal(backtestResult([{ r: 2, pct: 50 }, { r: 3, pct: 25 }], "tp", 4, null).total, 2.75);
// Bez partiala: TP = R:R
assert.equal(backtestResult([], "tp", 2, null).total, 2);
// 100% zatvoreno partialima: ishod ostatka nije bitan
assert.equal(backtestResult([{ r: 2, pct: 60 }, { r: 4, pct: 40 }], "manual", null, null).total, 2.8);
// Još otvoren: ukupno null, ali vidi se već ostvareno
r = backtestResult([{ r: 3, pct: 50 }], null, 5, null);
assert.equal(r.total, null);
assert.equal(r.realized, 1.5);
// Preko 100% -> greška
assert.ok(backtestResult([{ r: 1, pct: 70 }, { r: 2, pct: 40 }], "tp", 3, null).error);

console.log("backtest: svi testovi prošli");
