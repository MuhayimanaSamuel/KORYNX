import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Download,
  Eye,
  FileWarning,
  Info,
  Loader2,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sun,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import type {
  AdminOverviewDTO,
  AdminUserDTO,
  AdminWorkspaceDTO,
  AdminWorkspaceInspectDTO,
  PlatformRole,
  PublicUser,
  SecurityAuditLogDTO,
  SecurityEventType,
  SystemConfigDTO,
} from "../shared/types";
import { api } from "../lib/api";
import { ConfirmModal } from "./Modals";

type AdminTab = "users" | "workspaces" | "audit" | "system";

interface AdminPanelProps {
  currentUser: PublicUser;
  darkMode: boolean;
  onToggleTheme: () => void;
  onExitAdmin: () => void;
  onLogout: () => void;
  onSystemConfigChanged: (config: SystemConfigDTO) => void;
  onNotify: (msg: string, type?: "error" | "success") => void;
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminPanel({
  currentUser,
  darkMode,
  onToggleTheme,
  onExitAdmin,
  onLogout,
  onSystemConfigChanged,
  onNotify,
}: AdminPanelProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewDTO | null>(null);
  const [users, setUsers] = useState<AdminUserDTO[]>([]);
  const [workspaces, setWorkspaces] = useState<AdminWorkspaceDTO[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLogDTO[]>([]);

  // Filters
  const [userQuery, setUserQuery] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<"ALL" | PlatformRole>("ALL");
  const [workspaceQuery, setWorkspaceQuery] = useState("");
  const [auditTypeFilter, setAuditTypeFilter] = useState<"ALL" | SecurityEventType>("ALL");

  // Modals & Inspection
  const [inspectedWorkspace, setInspectedWorkspace] =
    useState<AdminWorkspaceInspectDTO | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<AdminUserDTO | null>(null);
  const [confirmDeleteWorkspace, setConfirmDeleteWorkspace] =
    useState<AdminWorkspaceDTO | null>(null);
  const [savingSwitchKey, setSavingSwitchKey] = useState<string | null>(null);

  const loadAll = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [ovRes, uRes, wRes, aRes] = await Promise.all([
          api.admin.overview(),
          api.admin.users(),
          api.admin.workspaces(),
          api.admin.auditLogs(),
        ]);
        setOverview(ovRes.overview);
        setUsers(uRes.users);
        setWorkspaces(wRes.workspaces);
        setAuditLogs(aRes.logs);
        onSystemConfigChanged(ovRes.overview.systemConfig);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : "Failed to load admin console", "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onNotify, onSystemConfigChanged]
  );

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== "ALL" && u.platformRole !== userRoleFilter) return false;
      if (q) {
        return (
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [users, userQuery, userRoleFilter]);

  const filteredWorkspaces = useMemo(() => {
    const q = workspaceQuery.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter(
      (w) =>
        w.name.toLowerCase().includes(q) ||
        w.ownerEmail.toLowerCase().includes(q) ||
        w.ownerName.toLowerCase().includes(q)
    );
  }, [workspaces, workspaceQuery]);

  const filteredLogs = useMemo(() => {
    if (auditTypeFilter === "ALL") return auditLogs;
    return auditLogs.filter((l) => l.eventType === auditTypeFilter);
  }, [auditLogs, auditTypeFilter]);

  async function handleRoleChange(user: AdminUserDTO, platformRole: PlatformRole) {
    try {
      await api.admin.updateUser(user.id, { platformRole });
      await loadAll(true);
      onNotify(`Updated ${user.name}'s platform role to ${platformRole}`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Unable to update role", "error");
    }
  }

  async function handleToggleSuspend(user: AdminUserDTO) {
    const nextStatus = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    try {
      await api.admin.updateUser(user.id, { status: nextStatus });
      await loadAll(true);
      onNotify(
        nextStatus === "SUSPENDED"
          ? `Suspended ${user.email}`
          : `Reactivated ${user.email}`,
        "success"
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Unable to update user status", "error");
    }
  }

  async function handleInspectWorkspace(workspaceId: string) {
    setInspectLoading(true);
    try {
      const { detail } = await api.admin.inspectWorkspace(workspaceId);
      setInspectedWorkspace(detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to inspect workspace", "error");
    } finally {
      setInspectLoading(false);
    }
  }

  async function handleToggleSwitch(
    key: "enableNewSignups" | "enableGuestDemo" | "maintenanceMode",
    nextValue: boolean
  ) {
    setSavingSwitchKey(key);
    try {
      const { systemConfig } = await api.admin.updateSystemConfig({ [key]: nextValue });
      setOverview((prev) => (prev ? { ...prev, systemConfig } : prev));
      onSystemConfigChanged(systemConfig);
      await loadAll(true);
      onNotify("System configuration updated", "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update system switch", "error");
    } finally {
      setSavingSwitchKey(null);
    }
  }

  function handleExportCsv() {
    const headers = [
      "Timestamp",
      "Event Type",
      "Severity",
      "Actor Email",
      "Target",
      "Details",
      "IP Address",
      "Device",
    ];
    const rows = filteredLogs.map((l) => [
      escapeCsvCell(l.createdAt),
      escapeCsvCell(l.eventType),
      escapeCsvCell(l.severity),
      escapeCsvCell(l.actorEmail),
      escapeCsvCell(l.target),
      escapeCsvCell(l.details),
      escapeCsvCell(l.ipAddress),
      escapeCsvCell(l.userAgent),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `korynx-security-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify("Security audit logs exported to CSV", "success");
  }

  const systemConfig = overview?.systemConfig;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Workspace</span>
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="font-display font-bold tracking-tight text-slate-900 dark:text-white">
                KORYNX
              </span>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                Super Admin Control Panel
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-slate-500 dark:text-slate-400 md:inline">
              {currentUser.email}
            </span>
            <button
              type="button"
              onClick={() => loadAll(true)}
              disabled={refreshing}
              aria-label="Refresh platform data"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
        {/* Master Overview Cards */}
        {loading || !overview ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
        ) : (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Total Registered Users</span>
                <Users className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-2 font-display text-3xl font-semibold text-slate-900 tabular-nums dark:text-white">
                {overview.totalUsers}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {overview.activeUsers} active · {overview.suspendedUsers} suspended
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Active Workspaces</span>
                <Building2 className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-2 font-display text-3xl font-semibold text-slate-900 tabular-nums dark:text-white">
                {overview.activeWorkspaces}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Multi-tenant RBAC isolated
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Total Boards & Tasks</span>
                <Sliders className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-2 font-display text-3xl font-semibold text-slate-900 tabular-nums dark:text-white">
                {overview.totalBoards} <span className="text-lg text-slate-400">/</span>{" "}
                {overview.totalTasks}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {overview.totalBoards} boards · {overview.totalTasks} tracked tasks
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>System Security Status</span>
                {overview.systemConfig.maintenanceMode ? (
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                )}
              </div>
              <p
                className={`mt-2 font-display text-xl font-semibold ${
                  overview.systemConfig.maintenanceMode
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {overview.systemConfig.maintenanceMode ? "Maintenance Mode" : "Protected"}
              </p>
              <p className="mt-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {overview.totalSecurityEvents} audit events ·{" "}
                {overview.storageEngine === "mongodb" ? "MongoDB Atlas" : "Local Store"}
              </p>
            </div>
          </section>
        )}

        {/* Section Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          {(
            [
              { id: "users", label: "User Management", count: users.length },
              { id: "workspaces", label: "Workspace Oversight", count: workspaces.length },
              { id: "audit", label: "Security & Audit Logs", count: auditLogs.length },
              { id: "system", label: "Global System Switches", count: null },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== null && (
                <span className="font-mono text-[11px] opacity-75 tabular-nums">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Tab 1: User Management */}
        {activeTab === "users" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Search users by name or email..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-sm outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(["ALL", "SUPER_ADMIN", "ADMIN", "MEMBER"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setUserRoleFilter(r)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                      userRoleFilter === r
                        ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                    }`}
                  >
                    {r === "ALL" ? "All Roles" : r}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Last Active</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    return (
                      <tr
                        key={u.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                          {u.name}
                          {isSelf && (
                            <span className="ml-1.5 text-xs font-normal text-slate-400">
                              (You)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {u.email}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            disabled={isSelf}
                            value={u.platformRole}
                            onChange={(e) =>
                              handleRoleChange(u, e.target.value as PlatformRole)
                            }
                            aria-label={`Change role for ${u.email}`}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          >
                            <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                            <option value="ADMIN">ADMIN</option>
                            <option value="MEMBER">MEMBER</option>
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              u.status === "ACTIVE"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-red-600 dark:text-red-400"
                            }`}
                          >
                            {u.status === "ACTIVE" ? (
                              <UserCheck className="h-3.5 w-3.5" />
                            ) : (
                              <UserX className="h-3.5 w-3.5" />
                            )}
                            <span>{u.status === "ACTIVE" ? "Active" : "Suspended"}</span>
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          {formatDateTime(u.lastActiveAt)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => handleToggleSuspend(u)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              {u.status === "ACTIVE" ? "Suspend" : "Unsuspend"}
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => setConfirmDeleteUser(u)}
                              aria-label={`Delete ${u.email}`}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                      >
                        No users match your search criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Tab 2: Workspace Oversight */}
        {activeTab === "workspaces" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="relative flex-1 max-w-sm">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={workspaceQuery}
                  onChange={(e) => setWorkspaceQuery(e.target.value)}
                  placeholder="Search workspaces or owners..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-sm outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Workspace</th>
                    <th className="px-4 py-3">Owner</th>
                    <th className="px-4 py-3 text-right">Members</th>
                    <th className="px-4 py-3 text-right">Boards</th>
                    <th className="px-4 py-3 text-right">Tasks</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredWorkspaces.map((ws) => (
                    <tr
                      key={ws.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {ws.name}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">{ws.slug}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {ws.ownerName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {ws.ownerEmail}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {ws.memberCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {ws.boardCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {ws.taskCount}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleInspectWorkspace(ws.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Inspect</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteWorkspace(ws)}
                            aria-label={`Delete ${ws.name}`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Tab 3: Security & Audit Logs */}
        {activeTab === "audit" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <select
                  value={auditTypeFilter}
                  onChange={(e) =>
                    setAuditTypeFilter(e.target.value as "ALL" | SecurityEventType)
                  }
                  aria-label="Filter security event type"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="ALL">All Security Events</option>
                  <option value="SUPER_ADMIN_LOGIN">Super Admin Logins</option>
                  <option value="ADMIN_LOGIN">Admin Logins</option>
                  <option value="ROLE_CHANGE">Role Changes</option>
                  <option value="USER_SUSPENDED">Suspended Users</option>
                  <option value="USER_UNSUSPENDED">Unsuspended Users</option>
                  <option value="USER_DELETED">Deleted Users</option>
                  <option value="WORKSPACE_DELETED">Workspace Deletions</option>
                  <option value="SYSTEM_CONFIG_UPDATED">System Config Changes</option>
                  <option value="USER_REGISTERED">User Registrations</option>
                </select>
                <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {filteredLogs.length} events
                </span>
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Details</th>
                    <th className="px-4 py-3">IP & Device</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLogs.map((log) => (
                    <tr
                      key={log.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                            log.severity === "CRITICAL"
                              ? "text-red-600 dark:text-red-400"
                              : log.severity === "WARNING"
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {log.severity === "CRITICAL" ? (
                            <ShieldAlert className="h-3.5 w-3.5" />
                          ) : log.severity === "WARNING" ? (
                            <FileWarning className="h-3.5 w-3.5" />
                          ) : (
                            <Info className="h-3.5 w-3.5" />
                          )}
                          <span>{log.eventType}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                        {log.actorEmail}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                        {log.details}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap dark:text-slate-400">
                        {log.ipAddress} · {log.userAgent}
                      </td>
                    </tr>
                  ))}
                  {filteredLogs.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                      >
                        No audit log events recorded for this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Tab 4: Global System Switches */}
        {activeTab === "system" && systemConfig && (
          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Global System Switches
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Changes take effect immediately across all active sessions and authentication gates.
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(
                [
                  {
                    key: "enableNewSignups",
                    title: "Enable New Signups",
                    description:
                      "Allow new users to register accounts via /api/auth/register. Existing accounts can still sign in.",
                    value: systemConfig.enableNewSignups,
                  },
                  {
                    key: "enableGuestDemo",
                    title: "Enable Guest Demo Mode",
                    description:
                      "Allow recruiters and visitors to use the 1-Click Guest Demo Login button on the sign-in page.",
                    value: systemConfig.enableGuestDemo,
                  },
                  {
                    key: "maintenanceMode",
                    title: "Maintenance Mode",
                    description:
                      "Displays a system-wide maintenance banner and puts standard workspace boards into read-only mode while keeping Super Admin access active.",
                    value: systemConfig.maintenanceMode,
                  },
                ] as const
              ).map((item) => {
                const busy = savingSwitchKey === item.key;
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-6 px-6 py-5"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>
                      <p className="max-w-xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {item.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.value}
                      aria-label={item.title}
                      disabled={busy}
                      onClick={() => handleToggleSwitch(item.key, !item.value)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        item.value
                          ? item.key === "maintenanceMode"
                            ? "bg-amber-600"
                            : "bg-blue-600"
                          : "bg-slate-300 dark:bg-slate-700"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          item.value ? "translate-x-6" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Inspect Workspace Modal */}
      {(inspectLoading || inspectedWorkspace) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            {inspectLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                <span>Loading workspace snapshot...</span>
              </div>
            ) : inspectedWorkspace ? (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      {inspectedWorkspace.workspace.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Owner: {inspectedWorkspace.workspace.ownerName} (
                      {inspectedWorkspace.workspace.ownerEmail}) ·{" "}
                      {inspectedWorkspace.workspace.memberCount} members
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedWorkspace(null)}
                    aria-label="Close inspection modal"
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Boards ({inspectedWorkspace.boards.length})
                  </h4>
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {inspectedWorkspace.boards.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                      >
                        <span className="font-medium">{b.title}</span>
                        <span className="font-mono text-xs text-slate-500 tabular-nums">
                          {b.taskCount} tasks
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Members ({inspectedWorkspace.members.length})
                  </h4>
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {inspectedWorkspace.members.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between px-3.5 py-2 text-xs"
                      >
                        <span>
                          <strong className="font-medium text-slate-900 dark:text-slate-100">
                            {m.user.name}
                          </strong>{" "}
                          <span className="text-slate-500">({m.user.email})</span>
                        </span>
                        <span className="font-mono text-slate-600 dark:text-slate-300">
                          {m.role}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteUser !== null}
        title="Delete User Account"
        description={`Permanently delete ${confirmDeleteUser?.name} (${confirmDeleteUser?.email})? This removes all workspace memberships and unassigns their tasks.`}
        confirmLabel="Delete Account"
        onClose={() => setConfirmDeleteUser(null)}
        onConfirm={async () => {
          if (!confirmDeleteUser) return;
          try {
            await api.admin.deleteUser(confirmDeleteUser.id);
            await loadAll(true);
            onNotify(`Deleted user ${confirmDeleteUser.email}`, "success");
          } catch (err) {
            onNotify(err instanceof Error ? err.message : "Failed to delete user", "error");
          }
        }}
      />

      <ConfirmModal
        open={confirmDeleteWorkspace !== null}
        title="Delete Workspace"
        description={`Permanently delete "${confirmDeleteWorkspace?.name}" and all ${confirmDeleteWorkspace?.boardCount} boards and ${confirmDeleteWorkspace?.taskCount} tasks inside it?`}
        confirmLabel="Delete Workspace"
        onClose={() => setConfirmDeleteWorkspace(null)}
        onConfirm={async () => {
          if (!confirmDeleteWorkspace) return;
          try {
            await api.admin.deleteWorkspace(confirmDeleteWorkspace.id);
            await loadAll(true);
            onNotify(`Deleted workspace "${confirmDeleteWorkspace.name}"`, "success");
          } catch (err) {
            onNotify(
              err instanceof Error ? err.message : "Failed to delete workspace",
              "error"
            );
          }
        }}
      />
    </div>
  );
}
