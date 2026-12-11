import {
  ChevronDown,
  Columns3,
  LogOut,
  Moon,
  Plus,
  Settings,
  ShieldAlert,
  Sun,
  Users,
  X,
} from "lucide-react";
import type { PublicUser, WorkspaceSummary } from "../shared/types";

export type DashboardTab = "board" | "team" | "settings";

interface SidebarProps {
  openMobile: boolean;
  onCloseMobile: () => void;
  user: PublicUser;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  activeBoardId: string | null;
  activeTab: DashboardTab;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSelectWorkspace: (wsId: string) => void;
  onSelectBoard: (boardId: string) => void;
  onSelectTab: (tab: DashboardTab) => void;
  onOpenNewWorkspace: () => void;
  onOpenNewBoard: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
}

export function Sidebar({
  openMobile,
  onCloseMobile,
  user,
  workspaces,
  activeWorkspace,
  activeBoardId,
  activeTab,
  darkMode,
  onToggleTheme,
  onSelectWorkspace,
  onSelectBoard,
  onSelectTab,
  onOpenNewWorkspace,
  onOpenNewBoard,
  onOpenAdmin,
  onLogout,
}: SidebarProps) {
  const isAdmin = activeWorkspace?.currentUserRole === "ADMIN";

  const content = (
    <div className="flex h-full w-64 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Brand Row */}
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
        <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
          KORYNX
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Workspace Selector */}
      <div className="border-b border-slate-200 p-3 dark:border-slate-800">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold text-slate-400">Workspace</span>
          <button
            type="button"
            onClick={onOpenNewWorkspace}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
          >
            <Plus className="h-3 w-3" />
            <span>New</span>
          </button>
        </div>

        <div className="relative">
          <select
            value={activeWorkspace?.id || ""}
            onChange={(e) => onSelectWorkspace(e.target.value)}
            aria-label="Switch workspace"
            className="w-full appearance-none rounded-lg border border-slate-200 bg-slate-50 py-2 pr-8 pl-3 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-2.5 right-2.5 h-4 w-4 text-slate-400" />
        </div>
      </div>

      {/* Navigation & Boards */}
      <div className="korynx-scroll flex-1 space-y-6 overflow-y-auto p-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold text-slate-400">Boards</span>
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenNewBoard}
                aria-label="Create new board"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="space-y-1">
            {(activeWorkspace?.boards || []).map((board) => {
              const selected = activeTab === "board" && activeBoardId === board.id;
              return (
                <button
                  key={board.id}
                  type="button"
                  onClick={() => {
                    onSelectBoard(board.id);
                    onSelectTab("board");
                    onCloseMobile();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                    selected
                      ? "bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                      : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
                  }`}
                >
                  <Columns3 className="h-4 w-4 shrink-0" />
                  <span className="truncate">{board.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 px-2">
            <span className="text-[11px] font-semibold text-slate-400">Management</span>
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                onSelectTab("team");
                onCloseMobile();
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                activeTab === "team"
                  ? "bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                  : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              <span>Team & Invites</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectTab("settings");
                onCloseMobile();
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                activeTab === "settings"
                  ? "bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                  : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span>Workspace Settings</span>
            </button>

            {user.platformRole === "SUPER_ADMIN" && (
              <button
                type="button"
                onClick={() => {
                  onOpenAdmin();
                  onCloseMobile();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
              >
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>Super Admin (/admin)</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Footer User & Theme */}
      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {user.name}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {activeWorkspace?.currentUserRole || "Member"}
              {user.isDemo ? " · Demo" : ""}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden h-full shrink-0 lg:block">{content}</aside>

      {openMobile && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50 h-full">{content}</aside>
        </div>
      )}
    </>
  );
}
