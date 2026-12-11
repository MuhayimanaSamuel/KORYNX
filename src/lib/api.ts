import type {
  ActivityLogDTO,
  BoardDetailDTO,
  ColumnDTO,
  Priority,
  PublicUser,
  Role,
  TaskDTO,
  WorkspaceInviteDTO,
  WorkspaceMemberDTO,
  WorkspaceSummary,
} from "../shared/types";

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export class ApiClientError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Requested-With", "Korynx");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (inMemoryToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(res.status, data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  auth: {
    async me() {
      const res = await request<{ user: PublicUser | null; token: string | null }>("/api/auth/me");
      if (res.token) setAuthToken(res.token);
      return res;
    },
    async login(email: string, password: string) {
      const res = await request<{ user: PublicUser; token: string }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      return res.user;
    },
    async register(name: string, email: string, password: string, skipDefaultWorkspace = false) {
      const res = await request<{ user: PublicUser; token: string }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, password, skipDefaultWorkspace }),
      });
      setAuthToken(res.token);
      return res.user;
    },
    async demoLogin() {
      const res = await request<{ user: PublicUser; token: string }>("/api/auth/demo", {
        method: "POST",
      });
      setAuthToken(res.token);
      return res.user;
    },
    async logout() {
      await request<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
      setAuthToken(null);
    },
    async wsTicket() {
      const res = await request<{ ticket: string }>("/api/auth/ws-ticket", {
        method: "POST",
      });
      return res.ticket;
    },
  },

  workspaces: {
    list: () => request<{ workspaces: WorkspaceSummary[] }>("/api/workspaces"),
    create: (name: string, description?: string) =>
      request<{ workspace: { id: string; name: string; slug: string }; defaultBoardId: string }>(
        "/api/workspaces",
        {
          method: "POST",
          body: JSON.stringify({ name, description }),
        }
      ),
    detail: (workspaceId: string) =>
      request<{
        workspace: { id: string; name: string; slug: string; description: string | null; ownerId: string };
        currentUserRole: Role;
        members: WorkspaceMemberDTO[];
        invites: WorkspaceInviteDTO[];
        activities: ActivityLogDTO[];
      }>(`/api/workspaces/${workspaceId}`),
    update: (workspaceId: string, data: { name?: string; description?: string | null }) =>
      request<{ workspace: { id: string; name: string; description: string | null } }>(
        `/api/workspaces/${workspaceId}`,
        {
          method: "PATCH",
          body: JSON.stringify(data),
        }
      ),
    createInvite: (workspaceId: string, data: { email?: string; role: Role }) =>
      request<{ invite: WorkspaceInviteDTO }>(`/api/workspaces/${workspaceId}/invites`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    revokeInvite: (workspaceId: string, inviteId: string) =>
      request<{ deleted: boolean }>(`/api/workspaces/${workspaceId}/invites/${inviteId}`, {
        method: "DELETE",
      }),
    updateMemberRole: (workspaceId: string, memberId: string, role: Role) =>
      request<{ member: WorkspaceMemberDTO }>(
        `/api/workspaces/${workspaceId}/members/${memberId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ role }),
        }
      ),
    removeMember: (workspaceId: string, memberId: string) =>
      request<{ deleted: boolean }>(`/api/workspaces/${workspaceId}/members/${memberId}`, {
        method: "DELETE",
      }),
  },

  invites: {
    preview: (token: string) =>
      request<{
        workspaceId: string;
        workspaceName: string;
        role: Role;
        restrictedEmail: string | null;
      }>(`/api/invites/${token}`),
    accept: (token: string) =>
      request<{ workspaceId: string; workspaceName: string }>(`/api/invites/${token}/accept`, {
        method: "POST",
      }),
  },

  boards: {
    create: (workspaceId: string, title: string, description?: string) =>
      request<{ board: { id: string; title: string; description: string | null } }>("/api/boards", {
        method: "POST",
        body: JSON.stringify({ workspaceId, title, description }),
      }),
    get: (boardId: string) => request<{ board: BoardDetailDTO }>(`/api/boards/${boardId}`),
  },

  columns: {
    create: (boardId: string, title: string, color?: string) =>
      request<{ column: ColumnDTO; activity: ActivityLogDTO }>("/api/columns", {
        method: "POST",
        body: JSON.stringify({ boardId, title, color }),
      }),
    update: (columnId: string, data: { title?: string; position?: number; color?: string | null }) =>
      request<{ column: ColumnDTO; activity?: ActivityLogDTO }>(`/api/columns/${columnId}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),
    delete: (columnId: string) =>
      request<{ deleted: boolean; activity: ActivityLogDTO }>(`/api/columns/${columnId}`, {
        method: "DELETE",
      }),
  },

  tasks: {
    create: (data: {
      boardId: string;
      columnId: string;
      title: string;
      description?: string;
      priority?: Priority;
      labels?: string[];
      assigneeId?: string | null;
      dueDate?: string | null;
    }) =>
      request<{ task: TaskDTO; activity: ActivityLogDTO }>("/api/tasks", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    reorder: (taskId: string, targetColumnId: string, position: number) =>
      request<{ task: TaskDTO; activity?: ActivityLogDTO }>("/api/tasks/reorder", {
        method: "PATCH",
        body: JSON.stringify({ taskId, targetColumnId, position }),
      }),
    update: (
      taskId: string,
      data: {
        title?: string;
        description?: string | null;
        priority?: Priority;
        labels?: string[];
        assigneeId?: string | null;
        dueDate?: string | null;
      }
    ) =>
      request<{ task: TaskDTO; activity: ActivityLogDTO }>(`/api/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),
    delete: (taskId: string) =>
      request<{ deleted: boolean; activity: ActivityLogDTO }>(`/api/tasks/${taskId}`, {
        method: "DELETE",
      }),
  },
};
