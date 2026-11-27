import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { btnPrimary, inputClass } from "../components/ui";

export default function Login() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMessage({ tone: "error", text: "Pogrešan email ili šifra." });
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password, options: { emailRedirectTo: window.location.origin },
      });
      if (error) setMessage({ tone: "error", text: error.message });
      else if (!data.session) setMessage({ tone: "info", text: "Proveri email i potvrdi nalog, pa se prijavi." });
    }
    setBusy(false);
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-950 p-4 text-slate-100">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex items-center gap-2">
          <img src="/logo.svg" alt="" className="h-8 w-8" />
          <h1 className="text-lg font-semibold">Trading Journal</h1>
        </div>
        <input className={inputClass} type="email" placeholder="Email" autoComplete="email" required
          value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className={inputClass} type="password" placeholder="Šifra" required minLength={8}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          value={password} onChange={(e) => setPassword(e.target.value)} />
        {message && (
          <p className={`text-sm ${message.tone === "error" ? "text-rose-400" : "text-sky-300"}`}>{message.text}</p>
        )}
        <button className={`${btnPrimary} w-full`} disabled={busy}>
          {mode === "login" ? "Prijava" : "Napravi nalog"}
        </button>
        <button type="button" className="w-full text-sm text-slate-400 hover:text-white"
          onClick={() => { setMode(mode === "login" ? "signup" : "login"); setMessage(null); }}>
          {mode === "login" ? "Nemaš nalog? Registruj se" : "Već imaš nalog? Prijavi se"}
        </button>
      </form>
    </div>
  );
}
