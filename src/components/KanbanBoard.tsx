import { useMemo, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { Plus, Search } from "lucide-react";
import type { BoardDetailDTO, ColumnDTO, Priority, PublicUser, TaskDTO } from "../shared/types";
import { api } from "../lib/api";
import { KanbanColumn } from "./KanbanColumn";
import { ConfirmModal } from "./Modals";
import { TaskCard } from "./TaskCard";
import { TaskDetailModal } from "./TaskDetailModal";

interface KanbanBoardProps {
  board: BoardDetailDTO;
  currentUser: PublicUser;
  onUpdateBoard: (updater: (prev: BoardDetailDTO) => BoardDetailDTO) => void;
  onNotify: (msg: string, type?: "error" | "success") => void;
}

type TaskFilter = "all" | "mine" | "urgent";

function computeMidpoint(prevPos?: number, nextPos?: number): number {
  if (prevPos === undefined && nextPos === undefined) return 1000;
  if (prevPos === undefined) return nextPos! / 2;
  if (nextPos === undefined) return prevPos + 1000;
  return (prevPos + nextPos) / 2;
}

export function KanbanBoard({
  board,
  currentUser,
  onUpdateBoard,
  onNotify,
}: KanbanBoardProps) {
  const canEdit =
    board.currentUserRole === "ADMIN" || board.currentUserRole === "EDITOR";

  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [selectedTask, setSelectedTask] = useState<TaskDTO | null>(null);
  const [deletingColumn, setDeletingColumn] = useState<ColumnDTO | null>(null);
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColumnTitle, setNewColumnTitle] = useState("");
  const [activeDragTask, setActiveDragTask] = useState<TaskDTO | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const sortedColumns = useMemo(
    () => [...board.columns].sort((a, b) => a.position - b.position),
    [board.columns]
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return board.tasks
      .filter((t) => {
        if (filter === "mine" && t.assigneeId !== currentUser.id) return false;
        if (filter === "urgent" && t.priority !== "URGENT" && t.priority !== "HIGH") {
          return false;
        }
        if (q) {
          const haystack = `${t.key} ${t.title} ${t.description || ""} ${t.labels.join(" ")}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.position - b.position);
  }, [board.tasks, currentUser.id, filter, searchQuery]);

  const tasksByColumn = useMemo(() => {
    const map = new Map<string, TaskDTO[]>();
    for (const col of sortedColumns) {
      map.set(col.id, []);
    }
    for (const task of filteredTasks) {
      const list = map.get(task.columnId);
      if (list) list.push(task);
    }
    return map;
  }, [filteredTasks, sortedColumns]);

  function handleDragStart(event: DragStartEvent) {
    if (!canEdit) return;
    const data = event.active.data.current;
    if (data?.type === "TASK") {
      setActiveDragTask(data.task as TaskDTO);
    }
  }

  function handleDragOver(event: DragOverEvent) {
    if (!canEdit) return;
    const { active, over } = event;
    if (!over) return;

    const activeData = active.data.current;
    if (activeData?.type !== "TASK") return;

    const activeTaskId = String(active.id);
    const overId = String(over.id);

    let targetColumnId: string | null = null;
    if (overId.startsWith("col:")) {
      targetColumnId = overId.slice(4);
    } else {
      const overTask = board.tasks.find((t) => t.id === overId);
      if (overTask) targetColumnId = overTask.columnId;
    }

    if (!targetColumnId) return;

    onUpdateBoard((prev) => {
      const currentTask = prev.tasks.find((t) => t.id === activeTaskId);
      if (!currentTask || currentTask.columnId === targetColumnId) return prev;
      return {
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === activeTaskId ? { ...t, columnId: targetColumnId! } : t
        ),
      };
    });
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveDragTask(null);
    if (!canEdit) return;
    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    // 1. Column Reorder
    if (activeId.startsWith("col:") && overId.startsWith("col:")) {
      const activeColId = activeId.slice(4);
      const overColId = overId.slice(4);
      if (activeColId === overColId) return;

      const oldIndex = sortedColumns.findIndex((c) => c.id === activeColId);
      const newIndex = sortedColumns.findIndex((c) => c.id === overColId);
      if (oldIndex === -1 || newIndex === -1) return;

      const reordered = arrayMove(sortedColumns, oldIndex, newIndex);
      const prevCol = reordered[newIndex - 1];
      const nextCol = reordered[newIndex + 1];
      const newPosition = computeMidpoint(prevCol?.position, nextCol?.position);

      const snapshot = board;
      onUpdateBoard((prev) => ({
        ...prev,
        columns: prev.columns.map((c) =>
          c.id === activeColId ? { ...c, position: newPosition } : c
        ),
      }));

      try {
        await api.columns.update(activeColId, { position: newPosition });
      } catch (err) {
        onUpdateBoard(() => snapshot);
        onNotify(err instanceof Error ? err.message : "Failed to reorder column", "error");
      }
      return;
    }

    // 2. Task Move / Reorder (Optimistic)
    const activeTask = board.tasks.find((t) => t.id === activeId);
    if (!activeTask) return;

    let targetColumnId = activeTask.columnId;
    if (overId.startsWith("col:")) {
      targetColumnId = overId.slice(4);
    } else {
      const overTask = board.tasks.find((t) => t.id === overId);
      if (overTask) targetColumnId = overTask.columnId;
    }

    const colTasks = board.tasks
      .filter((t) => t.columnId === targetColumnId && t.id !== activeId)
      .sort((a, b) => a.position - b.position);

    let insertIndex = colTasks.length;
    if (!overId.startsWith("col:")) {
      const overIndex = colTasks.findIndex((t) => t.id === overId);
      if (overIndex !== -1) insertIndex = overIndex;
    }

    const prevTask = colTasks[insertIndex - 1];
    const nextTask = colTasks[insertIndex];
    const newPosition = computeMidpoint(prevTask?.position, nextTask?.position);

    const snapshot = board;
    onUpdateBoard((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === activeId
          ? { ...t, columnId: targetColumnId, position: newPosition }
          : t
      ),
    }));

    try {
      const res = await api.tasks.reorder(activeId, targetColumnId, newPosition);
      if (res.activity) {
        onUpdateBoard((prev) => ({
          ...prev,
          activities: prev.activities.some((a) => a.id === res.activity!.id)
            ? prev.activities
            : [res.activity!, ...prev.activities],
        }));
      }
    } catch (err) {
      onUpdateBoard(() => snapshot);
      onNotify(err instanceof Error ? err.message : "Unable to move task", "error");
    }
  }

  async function handleCreateColumn(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newColumnTitle.trim();
    if (!trimmed) return;
    try {
      const { column, activity } = await api.columns.create(board.id, trimmed);
      onUpdateBoard((prev) => ({
        ...prev,
        columns: prev.columns.some((c) => c.id === column.id)
          ? prev.columns
          : [...prev.columns, column],
        activities: prev.activities.some((a) => a.id === activity.id)
          ? prev.activities
          : [activity, ...prev.activities],
      }));
      setNewColumnTitle("");
      setAddingColumn(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create column", "error");
    }
  }

  async function handleRenameColumn(columnId: string, title: string) {
    const snapshot = board;
    onUpdateBoard((prev) => ({
      ...prev,
      columns: prev.columns.map((c) => (c.id === columnId ? { ...c, title } : c)),
    }));
    try {
      await api.columns.update(columnId, { title });
    } catch (err) {
      onUpdateBoard(() => snapshot);
      onNotify(err instanceof Error ? err.message : "Failed to rename column", "error");
    }
  }

  async function handleCreateTask(columnId: string, title: string) {
    try {
      const { task, activity } = await api.tasks.create({
        boardId: board.id,
        columnId,
        title,
      });
      onUpdateBoard((prev) => ({
        ...prev,
        tasks: prev.tasks.some((t) => t.id === task.id) ? prev.tasks : [...prev.tasks, task],
        activities: prev.activities.some((a) => a.id === activity.id)
          ? prev.activities
          : [activity, ...prev.activities],
      }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create task", "error");
    }
  }

  async function handleSaveTask(
    taskId: string,
    patch: {
      title?: string;
      description?: string | null;
      priority?: Priority;
      labels?: string[];
      assigneeId?: string | null;
      dueDate?: string | null;
    }
  ) {
    const { task, activity } = await api.tasks.update(taskId, patch);
    onUpdateBoard((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === task.id ? task : t)),
      activities: prev.activities.some((a) => a.id === activity.id)
        ? prev.activities
        : [activity, ...prev.activities],
    }));
  }

  async function handleDeleteTask(taskId: string) {
    const { activity } = await api.tasks.delete(taskId);
    onUpdateBoard((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
      activities: prev.activities.some((a) => a.id === activity.id)
        ? prev.activities
        : [activity, ...prev.activities],
    }));
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Board Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/80 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks or keys..."
              className="w-56 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { id: "all", label: "All Tasks" },
                { id: "mine", label: "Assigned to Me" },
                { id: "urgent", label: "High & Urgent" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  filter === tab.id
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums dark:text-slate-400">
          <span>{board.tasks.length} tasks</span>
          <span aria-hidden="true">·</span>
          <span>{sortedColumns.length} columns</span>
        </div>
      </div>

      {/* Horizontal Kanban Canvas */}
      <div className="korynx-scroll flex-1 overflow-x-auto overflow-y-hidden p-5">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        >
          <div className="flex h-full items-start gap-4">
            <SortableContext
              items={sortedColumns.map((c) => `col:${c.id}`)}
              strategy={horizontalListSortingStrategy}
            >
              {sortedColumns.map((column) => (
                <KanbanColumn
                  key={column.id}
                  column={column}
                  tasks={tasksByColumn.get(column.id) || []}
                  canEdit={canEdit}
                  onCreateTask={handleCreateTask}
                  onRenameColumn={handleRenameColumn}
                  onDeleteColumn={(col) => setDeletingColumn(col)}
                  onSelectTask={(task) => setSelectedTask(task)}
                />
              ))}
            </SortableContext>

            {/* Add Column Composer */}
            {canEdit && (
              <div className="w-72 shrink-0">
                {addingColumn ? (
                  <form
                    onSubmit={handleCreateColumn}
                    className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={newColumnTitle}
                      onChange={(e) => setNewColumnTitle(e.target.value)}
                      placeholder="Column title (e.g. QA Testing)"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAddingColumn(false);
                          setNewColumnTitle("");
                        }}
                        className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={!newColumnTitle.trim()}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        Add Column
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingColumn(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-3 text-sm font-medium text-slate-600 transition-colors hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400 dark:hover:border-slate-600 dark:hover:text-slate-100"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Column</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <DragOverlay>
            {activeDragTask ? (
              <div className="w-[286px]">
                <TaskCard
                  task={activeDragTask}
                  canEdit={false}
                  onSelect={() => undefined}
                  isOverlay
                />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>

      <TaskDetailModal
        key={selectedTask?.id || "none"}
        task={selectedTask}
        members={board.members}
        canEdit={canEdit}
        onClose={() => setSelectedTask(null)}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
      />

      <ConfirmModal
        open={deletingColumn !== null}
        title="Delete Column"
        description={`Delete "${deletingColumn?.title}" and all tasks inside it? This action cannot be undone.`}
        confirmLabel="Delete Column"
        onClose={() => setDeletingColumn(null)}
        onConfirm={async () => {
          if (!deletingColumn) return;
          const colId = deletingColumn.id;
          const snapshot = board;
          onUpdateBoard((prev) => ({
            ...prev,
            columns: prev.columns.filter((c) => c.id !== colId),
            tasks: prev.tasks.filter((t) => t.columnId !== colId),
          }));
          try {
            const { activity } = await api.columns.delete(colId);
            onUpdateBoard((prev) => ({
              ...prev,
              activities: prev.activities.some((a) => a.id === activity.id)
                ? prev.activities
                : [activity, ...prev.activities],
            }));
          } catch (err) {
            onUpdateBoard(() => snapshot);
            onNotify(err instanceof Error ? err.message : "Failed to delete column", "error");
          }
        }}
      />
    </div>
  );
}
