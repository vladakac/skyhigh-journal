import { Link } from "react-router";
import { rMultiple, type Account, type Trade } from "../lib/types";
import { fmtDateTime, fmtDuration, fmtNum, fmtR, fmtSigned, pnlClass } from "../lib/format";
import { Badge } from "./ui";

export default function TradeRow({ trade, account, showAccount }: {
  trade: Trade; account?: Account; showAccount?: boolean;
}) {
  const open = trade.status === "open";
  const r = rMultiple(trade);
  return (
    <Link to={`/trades/${trade.id}`}
      className="flex items-center gap-3 border-b border-slate-800/70 px-1 py-2.5 last:border-0 hover:bg-slate-800/40">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-medium">{trade.symbol}</span>
          <Badge tone={trade.type === "buy" ? "blue" : "amber"}>{trade.type.toUpperCase()}</Badge>
          <span className="text-xs text-slate-500">{fmtNum(trade.lots)} lot</span>
          {trade.legs && <Badge tone="blue">{trade.legs.length - 1}× partial</Badge>}
          {open && <Badge tone="green">otvoren</Badge>}
          {trade.status === "missing" && <Badge>nepoznat</Badge>}
          {trade.notes && <span className="text-xs text-slate-500" title="Ima beleške">✎</span>}
        </div>
        <div className="mt-0.5 truncate text-xs text-slate-500">
          {fmtDateTime(open ? trade.open_time : trade.close_time)} · {fmtDuration(trade.open_time, open ? null : trade.close_time)}
          {showAccount && account ? ` · ${account.name}` : ""}
          {trade.setup ? ` · ${trade.setup}` : ""}
        </div>
      </div>
      <div className="text-right">
        <div className={`font-semibold tabular-nums ${pnlClass(trade.net_profit)}`}>{fmtSigned(trade.net_profit)}</div>
        {r !== null
          ? <div className="text-xs text-slate-500 tabular-nums">{fmtR(r)}</div>
          : trade.status === "closed" && <div className="text-[11px] text-amber-400/80" title="Upiši početni SL u detalju trejda">bez SL</div>}
      </div>
    </Link>
  );
}
