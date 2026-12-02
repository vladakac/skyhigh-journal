import { NavLink, Outlet } from "react-router";
import { useData } from "../context/DataContext";
import { supabase } from "../lib/supabase";

const NAV = [
  { to: "/", label: "Pregled", icon: "M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z" },
  { to: "/trades", label: "Trejdovi", icon: "M4 6h16M4 12h16M4 18h10" },
  { to: "/stats", label: "Statistika", icon: "M4 20V10m6 10V4m6 16v-7m4 7H2" },
  { to: "/accounts", label: "Nalozi", icon: "M3 7h18v12H3zM3 7l2-3h14l2 3M8 13h8" },
  { to: "/backtest", label: "Backtest", icon: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 3" },
  { to: "/news", label: "Vesti", icon: "M4 5h16v14H4zM4 9h16M8 3v4M16 3v4M8 13h3M8 16h6" },
];

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export function AccountSelect() {
  const { accounts, selectedAccountId, setSelectedAccountId } = useData();
  if (accounts.length === 0) return null;
  return (
    <select
      value={selectedAccountId}
      onChange={(e) => setSelectedAccountId(e.target.value)}
      className="max-w-[60vw] rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-slate-100"
    >
      <option value="all">Svi nalozi</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>{a.name}</option>
      ))}
    </select>
  );
}

export default function Layout() {
  const { session, loading, error } = useData();
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${isActive ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-100"}`;
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    `flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${isActive ? "text-sky-400" : "text-slate-500"}`;

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 md:flex">
      {/* desktop sidebar */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-slate-800 p-4 md:flex">
        <div className="mb-6 flex items-center gap-2 px-2">
          <img src="/logo.svg" alt="" className="h-7 w-7" />
          <span className="font-semibold">Trading Journal</span>
        </div>
        <nav className="flex flex-col gap-1">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} className={linkClass}>
              <Icon d={n.icon} /> {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto px-2 text-xs text-slate-500">
          <div className="truncate">{session?.user.email}</div>
          <button className="mt-2 text-slate-400 hover:text-white" onClick={() => supabase.auth.signOut()}>
            Odjava
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2 md:hidden">
            <img src="/logo.svg" alt="" className="h-6 w-6" />
            <span className="font-semibold">Journal</span>
          </div>
          <div className="hidden text-sm text-slate-500 md:block">{loading ? "Učitavanje..." : ""}</div>
          <AccountSelect />
        </header>

        {error && <div className="mx-4 mt-3 rounded-lg bg-rose-950 px-3 py-2 text-sm text-rose-200">Greška: {error}</div>}

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-24 md:pb-8">
          <Outlet />
        </main>
      </div>

      {/* mobilna donja navigacija */}
      <nav className="fixed inset-x-0 bottom-0 z-10 flex border-t border-slate-800 bg-slate-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === "/"} className={tabClass}>
            <Icon d={n.icon} /> {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
