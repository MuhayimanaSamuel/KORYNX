import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlertCircle, ArrowDown, ArrowUp, Calendar, Flame, GripVertical } from "lucide-react";
import type { Priority, TaskDTO } from "../shared/types";

interface TaskCardProps {
  task: TaskDTO;
  canEdit: boolean;
  onSelect: (task: TaskDTO) => void;
  isOverlay?: boolean;
}

const PRIORITY_META: Record<
  Priority,
  { label: string; colorClass: string; Icon: typeof AlertCircle }
> = {
  URGENT: {
    label: "Urgent",
    colorClass: "text-red-600 dark:text-red-400",
    Icon: Flame,
  },
  HIGH: {
    label: "High",
    colorClass: "text-amber-600 dark:text-amber-400",
    Icon: ArrowUp,
  },
  MEDIUM: {
    label: "Medium",
    colorClass: "text-blue-600 dark:text-blue-400",
    Icon: AlertCircle,
  },
  LOW: {
    label: "Low",
    colorClass: "text-slate-500 dark:text-slate-400",
    Icon: ArrowDown,
  },
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

function formatDueDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function TaskCard({ task, canEdit, onSelect, isOverlay = false }: TaskCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    data: { type: "TASK", task },
    disabled: !canEdit || isOverlay,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const priority = PRIORITY_META[task.priority];
  const PriorityIcon = priority.Icon;
  const dueText = formatDueDate(task.dueDate);

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={() => onSelect(task)}
      className={`group rounded-lg border bg-white p-3.5 transition-colors select-none dark:bg-slate-900 ${
        isDragging
          ? "border-blue-400 opacity-40 dark:border-blue-600"
          : isOverlay
          ? "border-blue-500 shadow-lg ring-2 ring-blue-500/20 dark:border-blue-400"
          : "border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700"
      } ${canEdit ? "cursor-pointer" : "cursor-default"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono tabular-nums">{task.key}</span>
          <span aria-hidden="true">·</span>
          <span className={`inline-flex items-center gap-1 font-medium ${priority.colorClass}`}>
            <PriorityIcon className="h-3 w-3" />
            <span>{priority.label}</span>
          </span>
        </div>

        {canEdit && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Drag ${task.title}`}
            className="rounded p-0.5 text-slate-400 opacity-0 transition-opacity hover:text-slate-600 group-hover:opacity-100 focus:opacity-100 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <h4 className="mt-2 line-clamp-2 text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">
        {task.title}
      </h4>

      {task.description && (
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {task.description}
        </p>
      )}

      {(task.labels.length > 0 || dueText || task.assignee) && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
          <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {task.labels.length > 0 && (
              <span className="truncate font-medium text-slate-600 dark:text-slate-300">
                {task.labels.slice(0, 2).join(" / ")}
              </span>
            )}
            {task.labels.length > 0 && dueText && <span aria-hidden="true">·</span>}
            {dueText && (
              <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                <Calendar className="h-3 w-3" />
                <span>{dueText}</span>
              </span>
            )}
          </div>

          {task.assignee && (
            <div
              title={`Assigned to ${task.assignee.name}`}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[10px] font-semibold text-white dark:bg-slate-200 dark:text-slate-900"
            >
              {getInitials(task.assignee.name)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
