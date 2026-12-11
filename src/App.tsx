import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, Menu, ShieldAlert, UserPlus } from "lucide-react";
import type {
  ActivityLogDTO,
  BoardDetailDTO,
  PublicUser,
  RealtimeBoardEvent,
  Role,
  SystemConfigDTO,
  WorkspaceInviteDTO,
  WorkspaceMemberDTO,
  WorkspaceSummary,
} from "./shared/types";
import { api } from "./lib/api";
import { useRealtimeBoard } from "./hooks/useRealtimeBoard";
import { ActivitySidebar } from "./components/ActivitySidebar";
import { AdminPanel } from "./components/AdminPanel";
import { AuthScreen } from "./components/AuthScreen";
import { InviteAcceptView } from "./components/InviteAcceptView";
import { KanbanBoard } from "./components/KanbanBoard";
import { CreateBoardModal, CreateWorkspaceModal } from "./components/Modals";
import { DashboardTab, Sidebar } from "./components/Sidebar";
import { TeamInvitesView } from "./components/TeamInvitesView";
import { WorkspaceSettingsView } from "./components/WorkspaceSettingsView";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

function getInviteTokenFromPath(): string | null {
  const match = window.location.pathname.match(/^\/invite\/([a-zA-Z0-9_-]+)$/);
  return match ? match[1] : null;
}

function isAdminPath(): boolean {
  return window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/");
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("korynx_theme") === "dark";
    } catch {
      return false;
    }
  });

  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [inviteToken, setInviteToken] = useState<string | null>(() => getInviteTokenFromPath());
  const [adminRoute, setAdminRoute] = useState<boolean>(() => isAdminPath());
  const [systemConfig, setSystemConfig] = useState<SystemConfigDTO | null>(null);

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>("board");

  const [boardDetail, setBoardDetail] = useState<BoardDetailDTO | null>(null);
  const [loadingBoard, setLoadingBoard] = useState(false);

  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMemberDTO[]>([]);
  const [workspaceInvites, setWorkspaceInvites] = useState<WorkspaceInviteDTO[]>([]);
  const [workspaceActivities, setWorkspaceActivities] = useState<ActivityLogDTO[]>([]);
  const [workspaceRole, setWorkspaceRole] = useState<Role>("VIEWER");

  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(true);
  const [newWorkspaceOpen, setNewWorkspaceOpen] = useState(false);
  const [newBoardOpen, setNewBoardOpen] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string; type: "error" | "success" } | null>(
    null
  );

  const notify = useCallback((message: string, type: "error" | "success" = "error") => {
    const id = Date.now();
    setToast({ id, message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4000);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
    try {
      localStorage.setItem("korynx_theme", darkMode ? "dark" : "light");
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  useEffect(() => {
    const onPopState = () => {
      setInviteToken(getInviteTokenFromPath());
      setAdminRoute(isAdminPath());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const loadWorkspaces = useCallback(
    async (preferredWorkspaceId?: string, preferredBoardId?: string) => {
      const { workspaces: list } = await api.workspaces.list();
      setWorkspaces(list);

      if (list.length === 0) {
        setActiveWorkspaceId(null);
        setActiveBoardId(null);
        setBoardDetail(null);
        return;
      }

      const targetWs =
        list.find((w) => w.id === (preferredWorkspaceId || activeWorkspaceId)) || list[0];
      setActiveWorkspaceId(targetWs.id);

      const targetBoard =
        targetWs.boards.find((b) => b.id === (preferredBoardId || activeBoardId)) ||
        targetWs.boards[0] ||
        null;
      setActiveBoardId(targetBoard ? targetBoard.id : null);
    },
    [activeBoardId, activeWorkspaceId]
  );

  useEffect(() => {
    let active = true;
    Promise.all([api.auth.me(), api.system.status().catch(() => ({ systemConfig: null }))])
      .then(async ([authRes, sysRes]) => {
        if (!active) return;
        if (sysRes.systemConfig) setSystemConfig(sysRes.systemConfig);
        setUser(authRes.user);
        if (authRes.user && !inviteToken && !adminRoute) {
          await loadWorkspaces();
        }
      })
      .finally(() => {
        if (active) setBooting(false);
      });

    return () => {
      active = false;
    };
  }, [inviteToken, adminRoute, loadWorkspaces]);

  const loadBoard = useCallback(async (boardId: string) => {
    setLoadingBoard(true);
    try {
      const { board } = await api.boards.get(boardId);
      setBoardDetail(board);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load board", "error");
    } finally {
      setLoadingBoard(false);
    }
  }, [notify]);

  const loadWorkspaceManagement = useCallback(async (workspaceId: string) => {
    try {
      const detail = await api.workspaces.detail(workspaceId);
      setWorkspaceMembers(detail.members);
      setWorkspaceInvites(detail.invites);
      setWorkspaceActivities(detail.activities);
      setWorkspaceRole(detail.currentUserRole);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load workspace details", "error");
    }
  }, [notify]);

  useEffect(() => {
    if (!user || inviteToken || adminRoute) return;
    if (activeTab === "board" && activeBoardId) {
      loadBoard(activeBoardId);
    } else if (activeWorkspaceId) {
      loadWorkspaceManagement(activeWorkspaceId);
    }
  }, [
    user,
    inviteToken,
    activeTab,
    activeBoardId,
    activeWorkspaceId,
    loadBoard,
    loadWorkspaceManagement,
  ]);

  const handleRealtimeEvent = useCallback(
    (event: RealtimeBoardEvent) => {
      setBoardDetail((prev) => {
        if (!prev) return prev;
        const activities =
          "activity" in event && event.activity
            ? prev.activities.some((a) => a.id === event.activity!.id)
              ? prev.activities
              : [event.activity!, ...prev.activities]
            : prev.activities;

        switch (event.type) {
          case "task:created":
            return {
              ...prev,
              tasks: prev.tasks.some((t) => t.id === event.task.id)
                ? prev.tasks
                : [...prev.tasks, event.task],
              activities,
            };
          case "task:updated":
            return {
              ...prev,
              tasks: prev.tasks.map((t) => (t.id === event.task.id ? event.task : t)),
              activities,
            };
          case "task:moved":
            return {
              ...prev,
              tasks: prev.tasks.map((t) =>
                t.id === event.taskId
                  ? { ...t, columnId: event.columnId, position: event.position }
                  : t
              ),
              activities,
            };
          case "task:deleted":
            return {
              ...prev,
              tasks: prev.tasks.filter((t) => t.id !== event.taskId),
              activities,
            };
          case "column:created":
            return {
              ...prev,
              columns: prev.columns.some((c) => c.id === event.column.id)
                ? prev.columns
                : [...prev.columns, event.column],
              activities,
            };
          case "column:updated":
            return {
              ...prev,
              columns: prev.columns.map((c) =>
                c.id === event.column.id ? event.column : c
              ),
              activities,
            };
          case "column:deleted":
            return {
              ...prev,
              columns: prev.columns.filter((c) => c.id !== event.columnId),
              tasks: prev.tasks.filter((t) => t.columnId !== event.columnId),
              activities,
            };
          default:
            return prev;
        }
      });
    },
    []
  );

  const { presenceMembers } = useRealtimeBoard({
    boardId:
      user && !inviteToken && !adminRoute && activeTab === "board" ? activeBoardId : null,
    onEvent: handleRealtimeEvent,
    onReconnectSync: () => {
      if (activeBoardId) loadBoard(activeBoardId);
    },
  });

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  function clearInviteRoute() {
    setInviteToken(null);
    window.history.pushState({}, "", "/");
  }

  function navigateToAdmin() {
    setAdminRoute(true);
    window.history.pushState({}, "", "/admin");
  }

  function exitAdminRoute() {
    setAdminRoute(false);
    window.history.pushState({}, "", "/");
    void loadWorkspaces();
  }

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="space-y-3 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Loading KORYNX...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        systemConfig={systemConfig}
        pendingInviteMessage={
          inviteToken ? "Sign in or register to accept your workspace invitation." : null
        }
        onAuthenticated={async (loggedInUser) => {
          setUser(loggedInUser);
          if (inviteToken) {
            return;
          }
          if (loggedInUser.platformRole === "SUPER_ADMIN") {
            navigateToAdmin();
            return;
          }
          if (adminRoute) {
            setAdminRoute(false);
            window.history.replaceState({}, "", "/");
          }
          await loadWorkspaces();
        }}
      />
    );
  }

  if (inviteToken) {
    return (
      <InviteAcceptView
        token={inviteToken}
        user={user}
        onAccepted={async (joinedWorkspaceId) => {
          clearInviteRoute();
          await loadWorkspaces(joinedWorkspaceId);
          setActiveTab("board");
          notify("Welcome to the workspace!", "success");
        }}
        onCancel={async () => {
          clearInviteRoute();
          await loadWorkspaces();
        }}
      />
    );
  }

  if (adminRoute) {
    if (user.platformRole !== "SUPER_ADMIN") {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              403 — Super Admin Access Restricted
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Your account ({user.email}) holds role{" "}
              <span className="font-mono font-medium">{user.platformRole}</span>. The /admin
              control panel is strictly restricted to SUPER_ADMIN accounts.
            </p>
            <button
              type="button"
              onClick={exitAdminRoute}
              className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              Return to Workspace
            </button>
          </div>
        </div>
      );
    }

    return (
      <>
        {systemConfig?.maintenanceMode && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/70 dark:text-amber-200">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Maintenance Mode is currently ACTIVE across the platform.</span>
            </span>
          </div>
        )}
        <AdminPanel
          currentUser={user}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onExitAdmin={exitAdminRoute}
          onSystemConfigChanged={(cfg) => setSystemConfig(cfg)}
          onNotify={notify}
          onLogout={async () => {
            await api.auth.logout();
            setUser(null);
            setAdminRoute(false);
            window.history.pushState({}, "", "/");
          }}
        />
        {toast && (
          <div
            role="status"
            className={`fixed right-5 bottom-5 z-50 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-lg ${
              toast.type === "error"
                ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
            }`}
          >
            {toast.message}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {systemConfig?.maintenanceMode && (
        <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/70 dark:text-amber-200">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>
              System Maintenance Mode is active. Workspaces are temporarily read-only.
            </span>
          </span>
        </div>
      )}
      <div className="flex min-h-0 flex-1 overflow-hidden">
      <Sidebar
        openMobile={sidebarMobileOpen}
        onCloseMobile={() => setSidebarMobileOpen(false)}
        user={user}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        activeBoardId={activeBoardId}
        activeTab={activeTab}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onSelectWorkspace={(wsId) => {
          const ws = workspaces.find((w) => w.id === wsId);
          setActiveWorkspaceId(wsId);
          setActiveBoardId(ws?.boards[0]?.id || null);
          setActiveTab("board");
        }}
        onSelectBoard={(bId) => setActiveBoardId(bId)}
        onSelectTab={(tab) => setActiveTab(tab)}
        onOpenNewWorkspace={() => setNewWorkspaceOpen(true)}
        onOpenNewBoard={() => setNewBoardOpen(true)}
        onOpenAdmin={navigateToAdmin}
        onLogout={async () => {
          await api.auth.logout();
          setUser(null);
          setWorkspaces([]);
          setBoardDetail(null);
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Workspace Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarMobileOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="truncate font-medium text-slate-500 dark:text-slate-400">
                {activeWorkspace?.name || "Workspaces"}
              </span>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="truncate font-display font-semibold text-slate-900 dark:text-white">
                {activeTab === "board"
                  ? boardDetail?.title || "Select a board"
                  : activeTab === "team"
                  ? "Team & Invites"
                  : "Settings"}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {/* Live Presence Avatar Stack */}
            {activeTab === "board" && presenceMembers.length > 0 && (
              <div className="hidden items-center gap-2 sm:flex">
                <div className="flex -space-x-2">
                  {presenceMembers.slice(0, 5).map((member) => (
                    <div
                      key={member.userId}
                      title={`${member.name} (${member.role}) — viewing now`}
                      style={{ backgroundColor: member.color }}
                      className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[10px] font-semibold text-white dark:border-slate-900"
                    >
                      {getInitials(member.name)}
                    </div>
                  ))}
                </div>
                <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {presenceMembers.length} online
                </span>
              </div>
            )}

            {activeWorkspace?.currentUserRole === "ADMIN" && (
              <button
                type="button"
                onClick={() => setActiveTab("team")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Invite</span>
              </button>
            )}

            {activeTab === "board" && (
              <button
                type="button"
                onClick={() => setActivityOpen((o) => !o)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activityOpen
                    ? "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300"
                    : "border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                <span>Activity</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="korynx-scroll min-w-0 flex-1 overflow-y-auto">
            {workspaces.length === 0 ? (
              <div className="flex h-full items-center justify-center p-6">
                <div className="max-w-sm space-y-4 text-center">
                  <h2 className="font-display text-lg font-semibold">
                    Create your first workspace
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Organize boards, invite collaborators, and track deliverables in real time.
                  </p>
                  <button
                    type="button"
                    onClick={() => setNewWorkspaceOpen(true)}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    Create Workspace
                  </button>
                </div>
              </div>
            ) : activeTab === "board" ? (
              loadingBoard || !boardDetail ? (
                <div className="flex gap-4 p-5">
                  {[1, 2, 3, 4].map((idx) => (
                    <div
                      key={idx}
                      className="h-96 w-[310px] shrink-0 animate-pulse rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900"
                    />
                  ))}
                </div>
              ) : (
                <KanbanBoard
                  board={boardDetail}
                  currentUser={user}
                  onUpdateBoard={(updater) =>
                    setBoardDetail((prev) => (prev ? updater(prev) : prev))
                  }
                  onNotify={notify}
                />
              )
            ) : activeTab === "team" && activeWorkspace ? (
              <TeamInvitesView
                workspaceId={activeWorkspace.id}
                workspaceName={activeWorkspace.name}
                currentUser={user}
                currentUserRole={workspaceRole}
                members={workspaceMembers}
                invites={workspaceInvites}
                onRefresh={() => loadWorkspaceManagement(activeWorkspace.id)}
                onSelfLeft={async () => {
                  await loadWorkspaces();
                  setActiveTab("board");
                }}
                onNotify={notify}
              />
            ) : activeTab === "settings" && activeWorkspace ? (
              <WorkspaceSettingsView
                key={activeWorkspace.id}
                workspace={{
                  id: activeWorkspace.id,
                  name: activeWorkspace.name,
                  slug: activeWorkspace.slug,
                  description: activeWorkspace.description,
                }}
                currentUserRole={workspaceRole}
                onUpdated={async () => {
                  await loadWorkspaces(activeWorkspace.id, activeBoardId || undefined);
                }}
                onNotify={notify}
              />
            ) : null}
          </main>

          {activeTab === "board" && boardDetail && (
            <ActivitySidebar
              open={activityOpen}
              activities={boardDetail.activities}
              onClose={() => setActivityOpen(false)}
            />
          )}
        </div>
      </div>
      </div>

      {/* Global Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed right-5 bottom-5 z-50 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-lg ${
            toast.type === "error"
              ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
              : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
          }`}
        >
          {toast.message}
        </div>
      )}

      <CreateWorkspaceModal
        open={newWorkspaceOpen}
        onClose={() => setNewWorkspaceOpen(false)}
        onCreate={async (name, description) => {
          const { workspace, defaultBoardId } = await api.workspaces.create(name, description);
          await loadWorkspaces(workspace.id, defaultBoardId);
          setActiveTab("board");
          notify(`Created "${workspace.name}"`, "success");
        }}
      />

      <CreateBoardModal
        open={newBoardOpen}
        onClose={() => setNewBoardOpen(false)}
        onCreate={async (title, description) => {
          if (!activeWorkspace) return;
          const { board } = await api.boards.create(activeWorkspace.id, title, description);
          await loadWorkspaces(activeWorkspace.id, board.id);
          setActiveTab("board");
          notify(`Created board "${board.title}"`, "success");
        }}
      />
    </div>
  );
}
