import { useState } from "react";
import { Check, Copy, Link2, Loader2, Trash2, UserPlus } from "lucide-react";
import type {
  PublicUser,
  Role,
  WorkspaceInviteDTO,
  WorkspaceMemberDTO,
} from "../shared/types";
import { api } from "../lib/api";
import { ConfirmModal } from "./Modals";

interface TeamInvitesViewProps {
  workspaceId: string;
  workspaceName: string;
  currentUser: PublicUser;
  currentUserRole: Role;
  members: WorkspaceMemberDTO[];
  invites: WorkspaceInviteDTO[];
  onRefresh: () => Promise<void>;
  onSelfLeft: () => Promise<void>;
  onNotify: (msg: string, type?: "error" | "success") => void;
}

export function TeamInvitesView({
  workspaceId,
  workspaceName,
  currentUser,
  currentUserRole,
  members,
  invites,
  onRefresh,
  onSelfLeft,
  onNotify,
}: TeamInvitesViewProps) {
  const isAdmin = currentUserRole === "ADMIN";
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("EDITOR");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [removingMember, setRemovingMember] = useState<WorkspaceMemberDTO | null>(null);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setCreatingInvite(true);
    try {
      const { invite } = await api.workspaces.createInvite(workspaceId, {
        email: inviteEmail.trim() || undefined,
        role: inviteRole,
      });
      setInviteEmail("");
      await onRefresh();
      const link = `${window.location.origin}/invite/${invite.token}`;
      await navigator.clipboard?.writeText(link).catch(() => undefined);
      setCopiedId(invite.id);
      setTimeout(() => setCopiedId((prev) => (prev === invite.id ? null : prev)), 2500);
      onNotify("Invite created and link copied to clipboard", "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create invite", "error");
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleRoleChange(memberId: string, role: Role) {
    try {
      await api.workspaces.updateMemberRole(workspaceId, memberId, role);
      await onRefresh();
      onNotify("Member role updated", "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update role", "error");
    }
  }

  async function handleCopyInvite(invite: WorkspaceInviteDTO) {
    const link = `${window.location.origin}/invite/${invite.token}`;
    await navigator.clipboard?.writeText(link).catch(() => undefined);
    setCopiedId(invite.id);
    setTimeout(() => setCopiedId((prev) => (prev === invite.id ? null : prev)), 2500);
    onNotify("Invite link copied", "success");
  }

  async function handleRevokeInvite(inviteId: string) {
    try {
      await api.workspaces.revokeInvite(workspaceId, inviteId);
      await onRefresh();
      onNotify("Invitation revoked", "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to revoke invite", "error");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6 lg:p-8">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
          Team & Invitations
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage member access and role permissions for {workspaceName}.
        </p>
      </div>

      {isAdmin && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Invite Teammates
            </h2>
          </div>

          <form onSubmit={handleCreateInvite} className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@company.com (leave blank for shareable link)"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-3">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as Role)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="EDITOR">Editor</option>
                <option value="VIEWER">Viewer</option>
                <option value="ADMIN">Admin</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={creatingInvite}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
              >
                {creatingInvite ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                <span>Create Invite</span>
              </button>
            </div>
          </form>

          {invites.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <h3 className="mb-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                Active Invite Links ({invites.length})
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {invites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-4 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {inv.email || "Open shareable invite link"}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        Role: {inv.role} · Expires{" "}
                        {new Date(inv.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(inv)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {copiedId === inv.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy Link</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeInvite(inv.id)}
                        aria-label="Revoke invite"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Members Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Workspace Members ({members.length})
          </h2>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {members.map((member) => {
            const isSelf = member.userId === currentUser.id;
            return (
              <div
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {member.user.name}
                    {isSelf && (
                      <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                        (You)
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {member.user.email} · Joined{" "}
                    <span className="tabular-nums">
                      {new Date(member.joinedAt).toLocaleDateString()}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {isAdmin ? (
                    <select
                      value={member.role}
                      onChange={(e) => handleRoleChange(member.id, e.target.value as Role)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      <option value="ADMIN">Admin</option>
                      <option value="EDITOR">Editor</option>
                      <option value="VIEWER">Viewer</option>
                    </select>
                  ) : (
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {member.role}
                    </span>
                  )}

                  {(isAdmin || isSelf) && (
                    <button
                      type="button"
                      onClick={() => setRemovingMember(member)}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      {isSelf ? "Leave" : "Remove"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <ConfirmModal
        open={removingMember !== null}
        title={
          removingMember?.userId === currentUser.id
            ? "Leave Workspace"
            : "Remove Member"
        }
        description={
          removingMember?.userId === currentUser.id
            ? `Are you sure you want to leave ${workspaceName}?`
            : `Remove ${removingMember?.user.name} from ${workspaceName}? They will lose access to all boards immediately.`
        }
        confirmLabel={removingMember?.userId === currentUser.id ? "Leave" : "Remove"}
        onClose={() => setRemovingMember(null)}
        onConfirm={async () => {
          if (!removingMember) return;
          const isSelf = removingMember.userId === currentUser.id;
          try {
            await api.workspaces.removeMember(workspaceId, removingMember.id);
            if (isSelf) {
              await onSelfLeft();
              onNotify(`Left ${workspaceName}`, "success");
            } else {
              await onRefresh();
              onNotify("Member removed", "success");
            }
          } catch (err) {
            onNotify(err instanceof Error ? err.message : "Action failed", "error");
          }
        }}
      />
    </div>
  );
}
