import { useEffect, useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import type { PublicUser, Role } from "../shared/types";
import { api } from "../lib/api";

interface InviteAcceptViewProps {
  token: string;
  user: PublicUser;
  onAccepted: (workspaceId: string) => void;
  onCancel: () => void;
}

export function InviteAcceptView({
  token,
  user,
  onAccepted,
  onCancel,
}: InviteAcceptViewProps) {
  const [preview, setPreview] = useState<{
    workspaceId: string;
    workspaceName: string;
    role: Role;
    restrictedEmail: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.invites
      .preview(token)
      .then((data) => {
        if (!active) return;
        setPreview(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Invalid invitation link");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleAccept() {
    setAccepting(true);
    setError(null);
    try {
      const res = await api.invites.accept(token);
      onAccepted(res.workspaceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to join workspace");
      setAccepting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <div className="flex flex-col items-center gap-3 py-8">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Validating workspace invitation...
            </p>
          </div>
        ) : error ? (
          <div className="space-y-4 text-center">
            <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Invitation Unavailable
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">{error}</p>
            <button
              type="button"
              onClick={onCancel}
              className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              Return to Workspaces
            </button>
          </div>
        ) : preview ? (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                <UserPlus className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Join {preview.workspaceName}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Signed in as {user.name} · Role: {preview.role}
                </p>
              </div>
            </div>

            {preview.restrictedEmail &&
              preview.restrictedEmail.toLowerCase() !== user.email.toLowerCase() && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  This invite is restricted to {preview.restrictedEmail}. Switch accounts to accept
                  it.
                </div>
              )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onCancel}
                className="flex-1 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={accepting}
                onClick={handleAccept}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {accepting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Accept & Join</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
