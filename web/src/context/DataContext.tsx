import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import {
  DEFAULT_SETTINGS, normalizeAccount, normalizeBacktest, normalizeTrade,
  type Account, type BacktestTrade, type Strategy, type Trade, type UserSettings,
} from "../lib/types";
import { buildPositions } from "../lib/positions";

interface DataState {
  session: Session | null;
  authReady: boolean;
  accounts: Account[];
  trades: Trade[];
  loading: boolean;
  /** prvo učitavanje podataka je završeno (do tada prazne liste ne znače "nema podataka") */
  ready: boolean;
  error: string | null;
  selectedAccountId: string; // "all" ili id naloga
  setSelectedAccountId: (id: string) => void;
  /** nalozi i trejdovi po izabranom filteru */
  visibleAccounts: Account[];
  /** pozicije (MT4 partiali spojeni u jednu) za izabrane naloge: za liste, statistiku i kalendar */
  visibleTrades: Trade[];
  /** pojedinačni MT4 tiketi za izabrane naloge (za pravila naloga: dnevni gubitak po danu zatvaranja) */
  visibleLegs: Trade[];
  /** sve pozicije, svi nalozi */
  positions: Trade[];
  reload: () => Promise<void>;
  patchTrade: (trade: Trade) => void;
  patchAccount: (account: Account) => void;
  removeAccount: (id: string) => void;
  // backtest + strategije + podešavanja
  strategies: Strategy[];
  settings: UserSettings;
  backtests: BacktestTrade[];
  patchStrategy: (s: Strategy) => void;
  removeStrategy: (id: string) => void;
  setSettings: (s: UserSettings) => void;
  patchBacktest: (b: BacktestTrade) => void;
  removeBacktest: (id: number) => void;
}

const DataContext = createContext<DataState | null>(null);
const SELECTED_KEY = "tj.selectedAccount";
const PAGE = 1000;

async function fetchAll<T>(table: string, normalize: (row: T) => T): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...(data as T[]).map(normalize));
    if (!data || data.length < PAGE) break;
  }
  return all;
}

/** Backtest tabele možda još nisu napravljene (migracija 0003) - tada vrati prazno */
async function optional<T>(p: PromiseLike<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    console.warn("Backtest podaci nisu učitani:", e);
    return fallback;
  }
}

function upsertById<T extends { id: string | number }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const copy = list.slice();
  copy[i] = item;
  return copy;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedAccountId, setSelectedState] = useState<string>(() => localStorage.getItem(SELECTED_KEY) ?? "all");
  const [strategies, setStrategies] = useState<Strategy[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [backtests, setBacktests] = useState<BacktestTrade[]>([]);

  const setSelectedAccountId = useCallback((id: string) => {
    localStorage.setItem(SELECTED_KEY, id);
    setSelectedState(id);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  const reload = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const [accRes, tradeList, strategyList, settingsRow, backtestList] = await Promise.all([
        supabase.from("accounts").select("*").order("created_at"),
        fetchAll<Trade>("trades", normalizeTrade),
        optional(
          supabase.from("strategies").select("*").order("name")
            .then(({ data, error }) => { if (error) throw error; return data as Strategy[]; }),
          [] as Strategy[],
        ),
        optional(
          supabase.from("user_settings").select("*").maybeSingle()
            .then(({ data, error }) => { if (error) throw error; return data as UserSettings | null; }),
          null,
        ),
        optional(fetchAll<BacktestTrade>("backtest_trades", normalizeBacktest), [] as BacktestTrade[]),
      ]);
      if (accRes.error) throw accRes.error;
      setAccounts((accRes.data as Account[]).map(normalizeAccount));
      setTrades(tradeList);
      setStrategies(strategyList);
      setSettings(settingsRow
        ? { ...settingsRow, default_risk_pct: Number(settingsRow.default_risk_pct) }
        : DEFAULT_SETTINGS);
      setBacktests(backtestList);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
      setReady(true);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setAccounts([]);
      setTrades([]);
      setStrategies([]);
      setSettings(DEFAULT_SETTINGS);
      setBacktests([]);
      return;
    }
    reload();

    // Realtime: EA upiše trejd -> aplikacija se odmah osveži
    const channel = supabase
      .channel(`journal-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "trades", filter: `user_id=eq.${userId}` }, (p) => {
        if (p.eventType === "DELETE") {
          const old = p.old as Partial<Trade>;
          setTrades((list) => list.filter((t) => t.id !== old.id));
        } else {
          setTrades((list) => upsertById(list, normalizeTrade(p.new as Trade)));
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "accounts", filter: `user_id=eq.${userId}` }, (p) => {
        if (p.eventType === "DELETE") {
          const old = p.old as Partial<Account>;
          setAccounts((list) => list.filter((a) => a.id !== old.id));
        } else {
          setAccounts((list) => upsertById(list, normalizeAccount(p.new as Account)));
        }
      })
      .subscribe();

    // posle povratka u aplikaciju (telefon) povuci sveže podatke
    const onVisible = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, reload]);

  const visibleAccounts = useMemo(
    () => (selectedAccountId === "all" ? accounts : accounts.filter((a) => a.id === selectedAccountId)),
    [accounts, selectedAccountId],
  );
  const positions = useMemo(() => buildPositions(trades), [trades]);
  const visibleIds = useMemo(() => new Set(visibleAccounts.map((a) => a.id)), [visibleAccounts]);
  const visibleTrades = useMemo(() => positions.filter((t) => visibleIds.has(t.account_id)), [positions, visibleIds]);
  const visibleLegs = useMemo(() => trades.filter((t) => visibleIds.has(t.account_id)), [trades, visibleIds]);

  // ako izabrani nalog više ne postoji, vrati na "svi"
  useEffect(() => {
    if (selectedAccountId !== "all" && accounts.length && !accounts.some((a) => a.id === selectedAccountId)) {
      setSelectedAccountId("all");
    }
  }, [accounts, selectedAccountId, setSelectedAccountId]);

  const value: DataState = {
    session, authReady, accounts, trades, loading, ready, error,
    selectedAccountId, setSelectedAccountId, visibleAccounts, visibleTrades, visibleLegs, positions, reload,
    strategies, settings, backtests,
    patchStrategy: (s) => setStrategies((list) => upsertById(list, s).sort((a, b) => a.name.localeCompare(b.name))),
    removeStrategy: (id) => {
      setStrategies((list) => list.filter((s) => s.id !== id));
      setBacktests((list) => list.map((b) => (b.strategy_id === id ? { ...b, strategy_id: null } : b)));
      setTrades((list) => list.map((t) => (t.strategy_id === id ? { ...t, strategy_id: null } : t)));
    },
    setSettings,
    patchBacktest: (b) => setBacktests((list) => upsertById(list, normalizeBacktest(b))),
    removeBacktest: (id) => setBacktests((list) => list.filter((b) => b.id !== id)),
    patchTrade: (t) => setTrades((list) => upsertById(list, normalizeTrade(t))),
    patchAccount: (a) => setAccounts((list) => upsertById(list, normalizeAccount(a))),
    removeAccount: (id) => {
      setAccounts((list) => list.filter((a) => a.id !== id));
      setTrades((list) => list.filter((t) => t.account_id !== id));
    },
  };

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataState {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData mora biti unutar DataProvider");
  return ctx;
}

/** Valuta za prikaz: ako svi vidljivi nalozi imaju istu valutu, koristi nju */
export function useDisplayCurrency(): string | null {
  const { visibleAccounts } = useData();
  const set = new Set(visibleAccounts.map((a) => a.currency).filter(Boolean));
  return set.size === 1 ? [...set][0]! : null;
}
