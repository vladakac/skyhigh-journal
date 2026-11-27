import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { normalizeAccount, normalizeTrade, type Account, type Trade } from "../lib/types";

interface DataState {
  session: Session | null;
  authReady: boolean;
  accounts: Account[];
  trades: Trade[];
  loading: boolean;
  error: string | null;
  selectedAccountId: string; // "all" ili id naloga
  setSelectedAccountId: (id: string) => void;
  /** nalozi i trejdovi po izabranom filteru */
  visibleAccounts: Account[];
  visibleTrades: Trade[];
  reload: () => Promise<void>;
  patchTrade: (trade: Trade) => void;
  patchAccount: (account: Account) => void;
  removeAccount: (id: string) => void;
}

const DataContext = createContext<DataState | null>(null);
const SELECTED_KEY = "tj.selectedAccount";
const PAGE = 1000;

async function fetchAllTrades(): Promise<Trade[]> {
  const all: Trade[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("trades")
      .select("*")
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...(data as Trade[]).map(normalizeTrade));
    if (!data || data.length < PAGE) break;
  }
  return all;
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
  const [error, setError] = useState<string | null>(null);
  const [selectedAccountId, setSelectedState] = useState<string>(() => localStorage.getItem(SELECTED_KEY) ?? "all");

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
      const [accRes, tradeList] = await Promise.all([
        supabase.from("accounts").select("*").order("created_at"),
        fetchAllTrades(),
      ]);
      if (accRes.error) throw accRes.error;
      setAccounts((accRes.data as Account[]).map(normalizeAccount));
      setTrades(tradeList);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setAccounts([]);
      setTrades([]);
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
  const visibleTrades = useMemo(() => {
    const ids = new Set(visibleAccounts.map((a) => a.id));
    return trades.filter((t) => ids.has(t.account_id));
  }, [trades, visibleAccounts]);

  // ako izabrani nalog više ne postoji, vrati na "svi"
  useEffect(() => {
    if (selectedAccountId !== "all" && accounts.length && !accounts.some((a) => a.id === selectedAccountId)) {
      setSelectedAccountId("all");
    }
  }, [accounts, selectedAccountId, setSelectedAccountId]);

  const value: DataState = {
    session, authReady, accounts, trades, loading, error,
    selectedAccountId, setSelectedAccountId, visibleAccounts, visibleTrades, reload,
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
