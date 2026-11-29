// Pokretanje: node src/lib/rules.test.ts   (iz foldera web)
import assert from "node:assert/strict";
import { ruleStatus } from "./rules.ts";
import type { Account, Trade } from "./types.ts";

const account = (o: Partial<Account>): Account => ({
  id: "a", user_id: "u", name: "FTMO 10k", account_type: "funded", platform: "mt4",
  initial_balance: 10000, max_daily_loss_pct: 5, max_loss_pct: 10, profit_target_pct: null,
  api_key_hash: null, account_number: "1", server: null, broker: null, currency: "USD",
  balance: 10000, equity: 10000, margin: 0, free_margin: 0, leverage: 100, read_only: true,
  ea_version: null, last_sync_at: null, created_at: "", ...o,
});

// 1) Nalog na 10.000: dnevno dno 9.500 (5%), iznad dna max gubitka 9.000 -> bez ograničenja
let s = ruleStatus(account({}), [] as Trade[])!;
assert.equal(s.daily!.floor, 9500);
assert.equal(s.daily!.limit, 500);
assert.equal(s.daily!.capped, false);

// 2) Nalog pao na 9.300: 5% bi dozvolilo dno 8.800, ali max gubitak je 9.000 -> dno 9.000, limit 300
s = ruleStatus(account({ balance: 9300, equity: 9300 }), [] as Trade[])!;
assert.equal(s.daily!.floor, 9000);
assert.equal(s.daily!.limit, 300);
assert.equal(s.daily!.nominal, 500);
assert.equal(s.daily!.capped, true);

// 3) Floating minus 150 na 9.300 -> iskorišćeno 50% dnevnog limita
s = ruleStatus(account({ balance: 9300, equity: 9150 }), [] as Trade[])!;
assert.equal(s.daily!.used, 0.5);

// 4) Isto pravilo važi i za druge platforme i tipove naloga
s = ruleStatus(account({ balance: 9300, equity: 9300, platform: "ctrader", account_type: "challenge" }), [] as Trade[])!;
assert.equal(s.daily!.floor, 9000);
assert.equal(s.daily!.capped, true);

// 5) Bez podešenog maksimalnog gubitka nema ograničenja
s = ruleStatus(account({ balance: 9300, equity: 9300, max_loss_pct: null }), [] as Trade[])!;
assert.equal(s.daily!.floor, 8800);
assert.equal(s.daily!.capped, false);

console.log("rules: svi testovi prošli");
