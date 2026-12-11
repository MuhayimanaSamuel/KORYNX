import { Activity, X } from "lucide-react";
import type { ActivityLogDTO } from "../shared/types";

interface ActivitySidebarProps {
  open: boolean;
  activities: ActivityLogDTO[];
  onClose: () => void;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const sec = Math.max(1, Math.floor(diffMs / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

export function ActivitySidebar({ open, activities, onClose }: ActivitySidebarProps) {
  if (!open) return null;

  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-80 flex-col border-l border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-900 lg:static lg:shadow-none">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Activity Feed
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close activity feed"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="korynx-scroll flex-1 divide-y divide-slate-100 overflow-y-auto px-4 dark:divide-slate-800/80">
        {activities.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No activity recorded on this board yet.
          </div>
        ) : (
          activities.map((item) => (
            <div key={item.id} className="py-3.5">
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {item.actorName}
                </span>{" "}
                {item.message}
              </p>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                <span>{formatRelativeTime(item.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span>{item.entityType.toLowerCase()}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
