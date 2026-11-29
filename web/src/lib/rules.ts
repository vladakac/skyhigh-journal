import { isClosedPosition, type Account, type Trade } from "./types.ts";

/** FTMO računa dnevni gubitak po ponoći u Pragu (CET/CEST) */
const RULES_TZ = "Europe/Prague";
const dayInTz = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: RULES_TZ });

/** Početni balans: iz podešavanja naloga, inače prvi depozit iz istorije */
export function initialBalance(account: Account, trades: Trade[]): number | null {
  if (account.initial_balance) return account.initial_balance;
  const deposits = trades
    .filter((t) => t.account_id === account.id && t.type === "balance" && t.profit > 0)
    .sort((a, b) => (a.open_time ?? "").localeCompare(b.open_time ?? ""));
  return deposits[0]?.profit ?? null;
}

export interface RuleStatus {
  initial: number;
  equity: number;
  balance: number;
  /** limit = stvarno dozvoljeni gubitak danas; nominal = procenat iz pravila; capped = ograničeno dnom max gubitka */
  daily?: { limit: number; nominal: number; result: number; used: number; floor: number; capped: boolean };
  maxLoss?: { limit: number; floor: number; used: number; distance: number };
  target?: { goal: number; progress: number; ratio: number };
}

export function ruleStatus(account: Account, trades: Trade[]): RuleStatus | null {
  const initial = initialBalance(account, trades);
  if (!initial || account.balance === null) return null;
  const balance = account.balance;
  const equity = account.equity ?? balance;
  const status: RuleStatus = { initial, equity, balance };

  const maxLossFloor = account.max_loss_pct ? initial - (initial * account.max_loss_pct) / 100 : null;

  if (account.max_daily_loss_pct) {
    const today = dayInTz(new Date());
    const closedToday = trades
      .filter((t) => t.account_id === account.id && isClosedPosition(t) && t.close_time && dayInTz(new Date(t.close_time)) === today)
      .reduce((s, t) => s + t.net_profit, 0);
    const dayStart = balance - closedToday;
    const nominal = (initial * account.max_daily_loss_pct) / 100;
    let floor = dayStart - nominal;
    // Dnevno dno nikad ispod dna maksimalnog gubitka, za svaki nalog i platformu
    // (npr. 10k nalog sa 10% max: dnevni limit nikad ne ide ispod 9.000, iako bi 5% dnevno dozvolilo više)
    const capped = maxLossFloor !== null && maxLossFloor > floor;
    if (capped) floor = maxLossFloor;
    const limit = Math.max(0, dayStart - floor);
    const result = equity - dayStart;
    status.daily = {
      limit, nominal, result, floor, capped,
      used: limit > 0 ? Math.max(0, -result) / limit : 1,
    };
  }
  if (account.max_loss_pct && maxLossFloor !== null) {
    const limit = initial - maxLossFloor;
    status.maxLoss = { limit, floor: maxLossFloor, used: Math.max(0, initial - equity) / limit, distance: equity - maxLossFloor };
  }
  if (account.profit_target_pct) {
    const goal = (initial * account.profit_target_pct) / 100;
    const progress = balance - initial;
    status.target = { goal, progress, ratio: progress / goal };
  }
  return status;
}
