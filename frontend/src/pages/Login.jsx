import { useState } from "react";
import { Link, useNavigate, Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Terminal, ArrowRight, Lightning } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function Login() {
  const { login, user } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("demo@memocoder.ai");
  const [password, setPassword] = useState("Demo@1234");
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/app" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await login(email, password);
      toast.success("Welcome back");
      nav("/app");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-neutral-950 text-neutral-100">
      {/* Left visual */}
      <div className="hidden lg:flex flex-1 relative overflow-hidden border-r border-neutral-800">
        <img
          src="https://images.unsplash.com/photo-1513346940221-6f673d962e97?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NTY2ODh8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMGRhcmslMjB5ZWxsb3clMjB0ZWNobm9sb2d5JTIwYmFja2dyb3VuZHxlbnwwfHx8fDE3ODIwMTkwODF8MA&ixlib=rb-4.1.0&q=85"
          alt=""
          className="absolute inset-0 w-full h-full object-cover opacity-60"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-neutral-950 via-neutral-950/70 to-transparent" />
        <div className="relative z-10 p-14 flex flex-col justify-between w-full">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-md bg-yellow-400 flex items-center justify-center">
              <Terminal weight="bold" className="text-black" size={22} />
            </div>
            <span className="font-mono text-sm tracking-[0.2em] text-neutral-300">MEMOCODER.AI</span>
          </div>
          <div className="space-y-6 max-w-md">
            <p className="text-xs font-mono tracking-[0.2em] uppercase text-yellow-400">/ persistent.engineer</p>
            <h1 className="text-5xl font-semibold leading-[1.05] tracking-tight">
              An AI engineer that <span className="text-yellow-400">remembers</span> every decision you make.
            </h1>
            <p className="text-neutral-400 text-base leading-relaxed">
              MemoCoder retrieves prior architecture choices, bug fixes & feature notes before answering — so context never resets.
            </p>
            <div className="flex items-center gap-2 text-xs font-mono text-neutral-500">
              <Lightning weight="fill" className="text-yellow-400" />
              powered by gemini 3.1 pro
            </div>
          </div>
        </div>
      </div>

      {/* Right form */}
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-10 flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-yellow-400 flex items-center justify-center">
              <Terminal weight="bold" className="text-black" size={20} />
            </div>
            <span className="font-mono text-sm tracking-[0.2em]">MEMOCODER.AI</span>
          </div>
          <p className="text-xs font-mono tracking-[0.2em] uppercase text-neutral-500 mb-3">// sign in</p>
          <h2 className="text-3xl font-semibold tracking-tight mb-8">Resume your session.</h2>

          <form onSubmit={submit} className="space-y-5" data-testid="login-form">
            <div className="space-y-2">
              <label className="text-xs font-mono tracking-[0.15em] uppercase text-neutral-500">email</label>
              <input
                data-testid="login-email-input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-neutral-900 border border-neutral-800 rounded-md px-4 py-3 text-neutral-100 placeholder:text-neutral-600 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400/40 outline-none transition-colors font-mono text-sm"
                placeholder="you@dev.io"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-mono tracking-[0.15em] uppercase text-neutral-500">password</label>
              <input
                data-testid="login-password-input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-neutral-900 border border-neutral-800 rounded-md px-4 py-3 text-neutral-100 placeholder:text-neutral-600 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400/40 outline-none transition-colors font-mono text-sm"
                placeholder="••••••••"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              data-testid="login-submit-button"
              className="w-full bg-yellow-400 hover:bg-yellow-500 disabled:opacity-50 text-black font-semibold py-3 rounded-md transition-colors flex items-center justify-center gap-2 group"
            >
              {busy ? "Signing in…" : "Enter workspace"}
              <ArrowRight weight="bold" className="group-hover:translate-x-0.5 transition-transform" />
            </button>
          </form>

          <p className="text-sm text-neutral-500 mt-8">
            No account?{" "}
            <Link to="/register" data-testid="go-to-register-link" className="text-yellow-400 hover:text-yellow-300 underline underline-offset-4">
              Create one
            </Link>
          </p>
          <p className="text-xs text-neutral-600 mt-6 font-mono">
            demo · demo@memocoder.ai / Demo@1234
          </p>
        </div>
      </div>
    </div>
  );
}
