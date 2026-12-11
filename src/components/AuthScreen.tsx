import { useState } from "react";
import {
  AlertTriangle,
  Columns3,
  Loader2,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { PublicUser, SystemConfigDTO } from "../shared/types";
import { api } from "../lib/api";

interface AuthScreenProps {
  onAuthenticated: (user: PublicUser) => void;
  pendingInviteMessage?: string | null;
  systemConfig: SystemConfigDTO | null;
}

export function AuthScreen({
  onAuthenticated,
  pendingInviteMessage,
  systemConfig,
}: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signupsDisabled = systemConfig ? !systemConfig.enableNewSignups : false;
  const maintenanceMode = systemConfig?.maintenanceMode ?? false;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const user =
        mode === "login"
          ? await api.auth.login(email, password)
          : await api.auth.register(name, email, password, Boolean(pendingInviteMessage));
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {maintenanceMode && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>
              System Maintenance Mode is active. Workspace edits are temporarily paused; Super Admin
              access remains online.
            </span>
          </span>
        </div>
      )}

      <header className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-5">
        <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          KORYNX
        </span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            disabled={mode === "login" && signupsDisabled}
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setError(null);
            }}
            className="text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
          >
            {mode === "login" ? "Create account" : "Sign in"}
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-10 lg:grid-cols-12 lg:py-16">
        <section className="space-y-8 lg:col-span-7">
          <div className="space-y-4">
            <h1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-5xl [text-wrap:balance]">
              Real-time project execution for distributed teams.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-400">
              Organize multi-tenant workspaces, drag and drop Kanban cards with instant optimistic
              updates, and govern the platform with live CISO audit controls.
            </p>
          </div>

          <div className="grid gap-6 border-t border-slate-200 pt-8 dark:border-slate-800 sm:grid-cols-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Columns3 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <span>Optimistic Kanban</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Zero-latency card movement backed by fractional ordering and server reconciliation.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <span>Live Presence</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                See active team members on every board and stream changes without page refreshes.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <span>Workspace & CISO RBAC</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Enforce workspace roles and govern users, audit logs, and system switches cleanly.
              </p>
            </div>
          </div>
        </section>

        <section className="lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
            {pendingInviteMessage && (
              <div className="mb-5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300">
                {pendingInviteMessage}
              </div>
            )}

            <div className="mb-6 space-y-1">
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                {mode === "login" ? "Sign in to KORYNX" : "Create your KORYNX account"}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {mode === "login"
                  ? "Enter your account credentials to continue."
                  : "Register to create workspaces or join a team via invite link."}
              </p>
            </div>

            {mode === "register" && signupsDisabled ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                New user registrations are currently paused by an administrator.
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                    {error}
                  </div>
                )}

                {mode === "register" && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-name"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Full name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {mode === "login" ? "Email or username" : "Work email"}
                  </label>
                  <input
                    id="auth-email"
                    type={mode === "login" ? "text" : "email"}
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    minLength={mode === "register" ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === "register" ? "Minimum 8 characters" : "Enter your password"}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{mode === "login" ? "Sign in" : "Create account"}</span>
                </button>
              </form>
            )}

            <div className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
              {mode === "login" ? (
                <>
                  Need a separate team account?{" "}
                  <button
                    type="button"
                    disabled={signupsDisabled}
                    onClick={() => {
                      setMode("register");
                      setError(null);
                    }}
                    className="font-medium text-blue-600 hover:underline disabled:opacity-40 dark:text-blue-400"
                  >
                    Register here
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("login");
                      setError(null);
                    }}
                    className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
