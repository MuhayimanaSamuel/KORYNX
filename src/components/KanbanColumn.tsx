import { useState } from "react";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripHorizontal, Plus, Trash2 } from "lucide-react";
import type { ColumnDTO, TaskDTO } from "../shared/types";
import { TaskCard } from "./TaskCard";

interface KanbanColumnProps {
  column: ColumnDTO;
  tasks: TaskDTO[];
  canEdit: boolean;
  onCreateTask: (columnId: string, title: string) => Promise<void>;
  onRenameColumn: (columnId: string, title: string) => Promise<void>;
  onDeleteColumn: (column: ColumnDTO) => void;
  onSelectTask: (task: TaskDTO) => void;
}

export function KanbanColumn({
  column,
  tasks,
  canEdit,
  onCreateTask,
  onRenameColumn,
  onDeleteColumn,
  onSelectTask,
}: KanbanColumnProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(column.title);
  const [addingTask, setAddingTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: `col:${column.id}`,
    data: { type: "COLUMN", column },
    disabled: !canEdit,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  async function commitRename() {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === column.title) {
      setTitleDraft(column.title);
      return;
    }
    await onRenameColumn(column.id, trimmed);
  }

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newTaskTitle.trim();
    if (!trimmed) return;
    setCreatingTask(true);
    try {
      await onCreateTask(column.id, trimmed);
      setNewTaskTitle("");
      setAddingTask(false);
    } finally {
      setCreatingTask(false);
    }
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex max-h-full w-[310px] shrink-0 flex-col rounded-xl border border-slate-200 bg-slate-100/75 dark:border-slate-800 dark:bg-slate-900/60 ${
        isDragging ? "opacity-50 ring-2 ring-blue-500/30" : ""
      }`}
    >
      {/* Column Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 px-3.5 py-3 dark:border-slate-800">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {canEdit && (
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Reorder ${column.title} column`}
              className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing"
            >
              <GripHorizontal className="h-3.5 w-3.5" />
            </button>
          )}

          {editingTitle && canEdit ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") {
                  setTitleDraft(column.title);
                  setEditingTitle(false);
                }
              }}
              className="w-full rounded border border-blue-500 bg-white px-1.5 py-0.5 text-sm font-semibold text-slate-900 outline-none dark:bg-slate-950 dark:text-white"
            />
          ) : (
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => {
                if (!canEdit) return;
                setTitleDraft(column.title);
                setEditingTitle(true);
              }}
              className={`truncate text-left font-display text-sm font-semibold text-slate-900 dark:text-slate-100 ${
                canEdit ? "hover:text-blue-600 dark:hover:text-blue-400" : ""
              }`}
            >
              {column.title}
            </button>
          )}

          <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {tasks.length}
          </span>
        </div>

        {canEdit && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setAddingTask(true)}
              aria-label={`Add task to ${column.title}`}
              className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteColumn(column)}
              aria-label={`Delete ${column.title} column`}
              className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Tasks List */}
      <div className="korynx-scroll flex-1 space-y-2.5 overflow-y-auto p-3 min-h-[120px]">
        <SortableContext
          items={tasks.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              canEdit={canEdit}
              onSelect={onSelectTask}
            />
          ))}
        </SortableContext>

        {tasks.length === 0 && !addingTask && (
          <div className="rounded-lg border border-dashed border-slate-300/80 px-3 py-6 text-center text-xs text-slate-400 dark:border-slate-700/80 dark:text-slate-500">
            Drop tasks here
          </div>
        )}

        {addingTask && canEdit && (
          <form onSubmit={handleQuickAdd} className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900">
            <input
              autoFocus
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Task title..."
              className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setAddingTask(false);
                  setNewTaskTitle("");
                }}
                className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingTask || !newTaskTitle.trim()}
                className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {creatingTask ? "Adding..." : "Add Task"}
              </button>
            </div>
          </form>
        )}
      </div>

      {canEdit && !addingTask && (
        <div className="border-t border-slate-200/70 p-2 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setAddingTask(true)}
            className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add task</span>
          </button>
        </div>
      )}
    </div>
  );
}
