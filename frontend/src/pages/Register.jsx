import { useState } from "react";
import { Link, useNavigate, Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Terminal, ArrowRight } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function Register() {
  const { register, user } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/app" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await register(form.email, form.password, form.name);
      toast.success("Account created");
      nav("/app");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Registration failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-950 text-neutral-100 p-8">
      <div className="w-full max-w-sm">
        <div className="mb-10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-md bg-yellow-400 flex items-center justify-center">
            <Terminal weight="bold" className="text-black" size={20} />
          </div>
          <span className="font-mono text-sm tracking-[0.2em]">MEMOCODER.AI</span>
        </div>
        <p className="text-xs font-mono tracking-[0.2em] uppercase text-neutral-500 mb-3">// new operator</p>
        <h2 className="text-3xl font-semibold tracking-tight mb-8">Spin up your memory.</h2>

        <form onSubmit={submit} className="space-y-5" data-testid="register-form">
          <div className="space-y-2">
            <label className="text-xs font-mono tracking-[0.15em] uppercase text-neutral-500">name</label>
            <input
              data-testid="register-name-input"
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-md px-4 py-3 placeholder:text-neutral-600 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400/40 outline-none font-mono text-sm"
              placeholder="Ada Lovelace"
            />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-mono tracking-[0.15em] uppercase text-neutral-500">email</label>
            <input
              data-testid="register-email-input"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-md px-4 py-3 placeholder:text-neutral-600 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400/40 outline-none font-mono text-sm"
              placeholder="you@dev.io"
            />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-mono tracking-[0.15em] uppercase text-neutral-500">password</label>
            <input
              data-testid="register-password-input"
              type="password"
              required
              minLength={6}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-md px-4 py-3 placeholder:text-neutral-600 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400/40 outline-none font-mono text-sm"
              placeholder="min. 6 characters"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            data-testid="register-submit-button"
            className="w-full bg-yellow-400 hover:bg-yellow-500 disabled:opacity-50 text-black font-semibold py-3 rounded-md transition-colors flex items-center justify-center gap-2"
          >
            {busy ? "Creating…" : "Create account"}
            <ArrowRight weight="bold" />
          </button>
        </form>

        <p className="text-sm text-neutral-500 mt-8">
          Already have an account?{" "}
          <Link to="/login" data-testid="go-to-login-link" className="text-yellow-400 hover:text-yellow-300 underline underline-offset-4">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
