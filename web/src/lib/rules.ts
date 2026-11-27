import { isClosedPosition, type Account, type Trade } from "./types";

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
  daily?: { limit: number; result: number; used: number; floor: number };
  maxLoss?: { limit: number; floor: number; used: number; distance: number };
  target?: { goal: number; progress: number; ratio: number };
}

export function ruleStatus(account: Account, trades: Trade[]): RuleStatus | null {
  const initial = initialBalance(account, trades);
  if (!initial || account.balance === null) return null;
  const balance = account.balance;
  const equity = account.equity ?? balance;
  const status: RuleStatus = { initial, equity, balance };

  if (account.max_daily_loss_pct) {
    const today = dayInTz(new Date());
    const closedToday = trades
      .filter((t) => t.account_id === account.id && isClosedPosition(t) && t.close_time && dayInTz(new Date(t.close_time)) === today)
      .reduce((s, t) => s + t.net_profit, 0);
    const dayStart = balance - closedToday;
    const limit = (initial * account.max_daily_loss_pct) / 100;
    const result = equity - dayStart;
    status.daily = { limit, result, used: Math.max(0, -result) / limit, floor: dayStart - limit };
  }
  if (account.max_loss_pct) {
    const limit = (initial * account.max_loss_pct) / 100;
    const floor = initial - limit;
    status.maxLoss = { limit, floor, used: Math.max(0, initial - equity) / limit, distance: equity - floor };
  }
  if (account.profit_target_pct) {
    const goal = (initial * account.profit_target_pct) / 100;
    const progress = balance - initial;
    status.target = { goal, progress, ratio: progress / goal };
  }
  return status;
}
