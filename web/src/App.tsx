import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { DataProvider, useData } from "./context/DataContext";
import { supabaseConfigured } from "./lib/supabase";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Trades from "./pages/Trades";
import TradeDetail from "./pages/TradeDetail";
import Stats from "./pages/Stats";
import Accounts from "./pages/Accounts";
import Backtest from "./pages/Backtest";
import BacktestForm from "./pages/BacktestForm";
import BacktestSettings from "./pages/BacktestSettings";
import News from "./pages/News";

function Routed() {
  const { session, authReady } = useData();
  if (!authReady) return <div className="min-h-dvh bg-slate-950" />;
  if (!session) return <Login />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="trades" element={<Trades />} />
        <Route path="trades/:id" element={<TradeDetail />} />
        <Route path="stats" element={<Stats />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="backtest" element={<Backtest />} />
        <Route path="backtest/new" element={<BacktestForm key="new" />} />
        <Route path="backtest/settings" element={<BacktestSettings />} />
        <Route path="backtest/:id" element={<BacktestForm />} />
        <Route path="news" element={<News />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  if (!supabaseConfigured) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-950 p-6 text-center text-slate-300">
        Nedostaju VITE_SUPABASE_URL i VITE_SUPABASE_ANON_KEY (fajl web/.env.local).
      </div>
    );
  }
  return (
    <BrowserRouter>
      <DataProvider>
        <Routed />
      </DataProvider>
    </BrowserRouter>
  );
}
