export type Role = "ADMIN" | "EDITOR" | "VIEWER";
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export type ActivityAction =
  | "WORKSPACE_CREATED"
  | "MEMBER_INVITED"
  | "MEMBER_JOINED"
  | "MEMBER_ROLE_UPDATED"
  | "MEMBER_REMOVED"
  | "BOARD_CREATED"
  | "BOARD_UPDATED"
  | "BOARD_DELETED"
  | "COLUMN_CREATED"
  | "COLUMN_RENAMED"
  | "COLUMN_REORDERED"
  | "COLUMN_DELETED"
  | "TASK_CREATED"
  | "TASK_UPDATED"
  | "TASK_MOVED"
  | "TASK_ASSIGNED"
  | "TASK_DELETED";

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  isDemo: boolean;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  ownerId: string;
  currentUserRole: Role;
  memberCount: number;
  boardCount: number;
  boards: Array<{ id: string; title: string; description: string | null }>;
  createdAt: string;
}

export interface WorkspaceMemberDTO {
  id: string;
  role: Role;
  userId: string;
  workspaceId: string;
  joinedAt: string;
  user: PublicUser;
}

export interface WorkspaceInviteDTO {
  id: string;
  workspaceId: string;
  email: string | null;
  token: string;
  role: Role;
  invitedById: string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export interface ColumnDTO {
  id: string;
  title: string;
  position: number;
  color: string | null;
  boardId: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDTO {
  id: string;
  key: string;
  title: string;
  description: string | null;
  position: number;
  priority: Priority;
  labels: string[];
  dueDate: string | null;
  columnId: string;
  boardId: string;
  assigneeId: string | null;
  assignee: PublicUser | null;
  creatorId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLogDTO {
  id: string;
  action: ActivityAction;
  entityType: string;
  entityId: string;
  entityTitle: string;
  message: string;
  workspaceId: string;
  boardId: string | null;
  actorId: string;
  actorName: string;
  actorImage?: string | null;
  createdAt: string;
}

export interface PresenceMember {
  userId: string;
  name: string;
  email: string;
  role: Role;
  color: string;
  connectedAt: string;
}

export interface BoardDetailDTO {
  id: string;
  title: string;
  description: string | null;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  currentUserRole: Role;
  columns: ColumnDTO[];
  tasks: TaskDTO[];
  members: WorkspaceMemberDTO[];
  activities: ActivityLogDTO[];
}

export type RealtimeBoardEvent =
  | { type: "task:created"; actorId: string; task: TaskDTO; activity?: ActivityLogDTO }
  | { type: "task:updated"; actorId: string; task: TaskDTO; activity?: ActivityLogDTO }
  | {
      type: "task:moved";
      actorId: string;
      taskId: string;
      columnId: string;
      position: number;
      activity?: ActivityLogDTO;
    }
  | { type: "task:deleted"; actorId: string; taskId: string; activity?: ActivityLogDTO }
  | { type: "column:created"; actorId: string; column: ColumnDTO; activity?: ActivityLogDTO }
  | { type: "column:updated"; actorId: string; column: ColumnDTO; activity?: ActivityLogDTO }
  | { type: "column:deleted"; actorId: string; columnId: string; activity?: ActivityLogDTO }
  | { type: "presence:update"; boardId: string; members: PresenceMember[] };
