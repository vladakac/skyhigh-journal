import type { Account, Trade } from "../lib/types";
import { ruleStatus } from "../lib/rules";
import { fmtAgo, fmtMoney, fmtPct, fmtSigned, pnlClass } from "../lib/format";
import { Badge, Card, ProgressBar } from "./ui";

export default function RulesCard({ account, trades }: { account: Account; trades: Trade[] }) {
  const s = ruleStatus(account, trades);
  const cur = account.currency;
  const stale = !account.last_sync_at || Date.now() - new Date(account.last_sync_at).getTime() > 5 * 60_000;

  return (
    <Card
      title={account.name}
      action={<Badge tone={stale ? "amber" : "green"}>sync {fmtAgo(account.last_sync_at)}</Badge>}
    >
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <div className="text-xs text-slate-400">Balans</div>
          <div className="font-semibold tabular-nums">{fmtMoney(account.balance, cur)}</div>
        </div>
        <div>
          <div className="text-xs text-slate-400">Equity</div>
          <div className={`font-semibold tabular-nums ${pnlClass((account.equity ?? 0) - (account.balance ?? 0))}`}>
            {fmtMoney(account.equity, cur)}
          </div>
        </div>
      </div>

      {s && (
        <div className="mt-4 space-y-3 text-sm">
          {s.daily && (
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-400">Dnevni gubitak (limit {fmtMoney(s.daily.limit, cur)})</span>
                <span className={pnlClass(s.daily.result)}>{fmtSigned(s.daily.result, cur)}</span>
              </div>
              <ProgressBar value={s.daily.used} tone={s.daily.used > 0.7 ? "red" : s.daily.used > 0.4 ? "amber" : "green"} />
              <div className="mt-1 text-[11px] text-slate-500">Equity ne sme ispod {fmtMoney(s.daily.floor, cur)} danas</div>
              {s.daily.capped && (
                <div className="mt-0.5 text-[11px] text-amber-300/80">
                  Dnevni limit je smanjen sa {fmtMoney(s.daily.nominal, cur)} jer je dno maksimalnog gubitka bliže.
                </div>
              )}
            </div>
          )}
          {s.maxLoss && (
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-400">Maksimalni gubitak (dno {fmtMoney(s.maxLoss.floor, cur)})</span>
                <span className="text-slate-300">još {fmtMoney(s.maxLoss.distance, cur)}</span>
              </div>
              <ProgressBar value={s.maxLoss.used} tone={s.maxLoss.used > 0.7 ? "red" : s.maxLoss.used > 0.4 ? "amber" : "green"} />
            </div>
          )}
          {s.target && (
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-400">Profit cilj {fmtMoney(s.target.goal, cur)}</span>
                <span className={pnlClass(s.target.progress)}>{fmtPct(s.target.ratio, 0)}</span>
              </div>
              <ProgressBar value={s.target.ratio} tone="green" />
            </div>
          )}
          {!s.daily && !s.maxLoss && !s.target && (
            <div className="text-xs text-slate-500">Podesi pravila (dnevni/maks. gubitak, cilj) na stranici Nalozi.</div>
          )}
        </div>
      )}
    </Card>
  );
}
