import crypto from "crypto";
import bcrypt from "bcryptjs";
import express from "express";
import { z } from "zod";
import type { BoardDetailDTO, Priority, Role } from "../shared/types.ts";
import {
  clearSessionCookie,
  createWsTicket,
  extractAuthToken,
  setSessionCookie,
  signSessionToken,
  verifySessionToken,
} from "./auth.ts";
import {
  ApiError,
  assertSameOriginOrHeader,
  extractClientMetadata,
  handleApiError,
  requireBoardRole,
  requireSession,
  requireWorkspaceRole,
} from "./permissions.ts";
import { broadcastBoardEvent, getPusherServer } from "./realtime.ts";
import { createAdminRouter } from "./adminRoutes.ts";
import { newId, store, toPublicUser } from "./store.ts";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(60),
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(100),
});

const loginSchema = z.object({
  email: z.string().trim().min(1, "Email or username is required"),
  password: z.string().min(1, "Password is required"),
});

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, "Workspace name must be at least 2 characters").max(50),
  description: z.string().trim().max(240).optional(),
});

const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(50).optional(),
  description: z.string().trim().max(240).nullable().optional(),
});

const createInviteSchema = z.object({
  email: z.string().trim().email().toLowerCase().optional().or(z.literal("")),
  role: z.enum(["ADMIN", "EDITOR", "VIEWER"]).default("EDITOR"),
});

const updateMemberRoleSchema = z.object({
  role: z.enum(["ADMIN", "EDITOR", "VIEWER"]),
});

const createBoardSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().trim().min(2, "Board title must be at least 2 characters").max(60),
  description: z.string().trim().max(200).optional(),
});

const createColumnSchema = z.object({
  boardId: z.string().min(1),
  title: z.string().trim().min(1, "Column title is required").max(40),
  color: z.string().trim().max(24).optional(),
});

const updateColumnSchema = z.object({
  title: z.string().trim().min(1).max(40).optional(),
  position: z.number().finite().optional(),
  color: z.string().trim().max(24).nullable().optional(),
});

const createTaskSchema = z.object({
  boardId: z.string().min(1),
  columnId: z.string().min(1),
  title: z.string().trim().min(1, "Task title is required").max(140),
  description: z.string().trim().max(2000).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  labels: z.array(z.string().trim().min(1).max(24)).max(6).default([]),
  assigneeId: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  labels: z.array(z.string().trim().min(1).max(24)).max(6).optional(),
  assigneeId: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
});

const reorderTaskSchema = z.object({
  taskId: z.string().min(1),
  targetColumnId: z.string().min(1),
  position: z.number().finite(),
});

function slugifyWorkspace(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 30);
  return `${base || "workspace"}-${crypto.randomBytes(3).toString("hex")}`;
}

export function createApiRouter() {
  const router = express.Router();

  // Enforce CSRF protection on cookie-authenticated mutations
  router.use((req, res, next) => {
    try {
      assertSameOriginOrHeader(req);
      next();
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Health & Config Capabilities
  // ---------------------------------------------------------------------------
  router.get("/health", async (_req, res) => {
    const mongoActive = await store.isMongoActive();
    res.json({
      ok: true,
      storage: mongoActive ? "mongodb" : "local-persistent",
      realtime: getPusherServer() ? "pusher+websocket" : "websocket",
    });
  });

  router.get("/system/status", async (_req, res) => {
    try {
      const systemConfig = await store.getSystemConfig();
      res.json({ systemConfig });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Authentication
  // ---------------------------------------------------------------------------
  router.get("/auth/me", async (req, res) => {
    try {
      const token = extractAuthToken(req);
      const userId = verifySessionToken(token ?? undefined);
      if (!userId) {
        res.json({ user: null, token: null });
        return;
      }
      const user = await store.findUserById(userId);
      if (!user || user.status === "SUSPENDED") {
        res.json({ user: null, token: null });
        return;
      }
      res.json({ user: toPublicUser(user), token });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.post("/auth/register", async (req, res) => {
    try {
      const config = await store.getSystemConfig();
      if (!config.enableNewSignups) {
        throw new ApiError(403, "New account signups are currently disabled by an administrator");
      }

      const { name, email, password } = registerSchema.parse(req.body);
      const existing = await store.findUserByEmail(email);
      if (existing) {
        throw new ApiError(409, "An account with this email already exists");
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const now = new Date().toISOString();
      const user = await store.createUser({
        id: newId(),
        name,
        email,
        image: null,
        passwordHash,
        isDemo: false,
        platformRole: "MEMBER",
        status: "ACTIVE",
        lastActiveAt: now,
        createdAt: now,
      });

      const meta = extractClientMetadata(req);
      await store.createSecurityLog({
        id: newId(),
        eventType: "USER_REGISTERED",
        severity: "INFO",
        actorId: user.id,
        actorEmail: user.email,
        target: user.email,
        details: `New user account registered (${user.name})`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        createdAt: now,
      });

      // Provision a personal starter workspace unless user is registering via invite flow
      if (!req.body?.skipDefaultWorkspace) {
        const ws = await store.createWorkspace({
          id: newId(),
          name: `${name.split(" ")[0]}'s Workspace`,
          slug: slugifyWorkspace(`${name.split(" ")[0]}-ws`),
          description: "Personal collaborative workspace",
          ownerId: user.id,
          createdAt: now,
          updatedAt: now,
        });
        await store.createMember({
          id: newId(),
          role: "ADMIN",
          userId: user.id,
          workspaceId: ws.id,
          joinedAt: now,
        });
        const board = await store.createBoard({
          id: newId(),
          title: "Project Roadmap",
          description: "Track tasks and milestones in real time",
          workspaceId: ws.id,
          taskSeq: 1,
          createdAt: now,
          updatedAt: now,
        });
        const colTodo = await store.createColumn({
          id: newId(),
          title: "To Do",
          position: 1000,
          color: "#64748b",
          boardId: board.id,
          createdAt: now,
          updatedAt: now,
        });
        await Promise.all([
          store.createColumn({
            id: newId(),
            title: "In Progress",
            position: 2000,
            color: "#2563eb",
            boardId: board.id,
            createdAt: now,
            updatedAt: now,
          }),
          store.createColumn({
            id: newId(),
            title: "Done",
            position: 3000,
            color: "#16a34a",
            boardId: board.id,
            createdAt: now,
            updatedAt: now,
          }),
        ]);
        await store.createTask({
          id: newId(),
          key: "KRN-1",
          title: "Invite your team and try real-time drag-and-drop",
          description: "Share an invite link from Team Settings or drag this card to In Progress.",
          position: 1000,
          priority: "MEDIUM",
          labels: ["onboarding"],
          dueDate: null,
          columnId: colTodo.id,
          boardId: board.id,
          assigneeId: user.id,
          creatorId: user.id,
          createdAt: now,
          updatedAt: now,
        });
      }

      const token = signSessionToken(user.id);
      setSessionCookie(req, res, token);
      res.status(201).json({ user: toPublicUser(user), token });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.post("/auth/login", async (req, res) => {
    try {
      const { email, password } = loginSchema.parse(req.body);
      const user = await store.findUserByLoginIdentifier(email);
      if (!user || !user.passwordHash) {
        throw new ApiError(401, "Invalid credentials");
      }
      if (user.status === "SUSPENDED") {
        throw new ApiError(403, "This account has been suspended by a Super Admin");
      }
      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        throw new ApiError(401, "Invalid credentials");
      }

      await store.touchUserLastActive(user.id);

      if (user.platformRole === "SUPER_ADMIN" || user.platformRole === "ADMIN") {
        const meta = extractClientMetadata(req);
        await store.createSecurityLog({
          id: newId(),
          eventType: user.platformRole === "SUPER_ADMIN" ? "SUPER_ADMIN_LOGIN" : "ADMIN_LOGIN",
          severity: user.platformRole === "SUPER_ADMIN" ? "WARNING" : "INFO",
          actorId: user.id,
          actorEmail: user.email,
          target: user.platformRole === "SUPER_ADMIN" ? "/admin" : "Workspace",
          details:
            user.platformRole === "SUPER_ADMIN"
              ? `Super Admin authenticated (${user.email})`
              : `Admin authenticated (${user.email})`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          createdAt: new Date().toISOString(),
        });
      }

      const token = signSessionToken(user.id);
      setSessionCookie(req, res, token);
      res.json({ user: toPublicUser(user), token });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.post("/auth/demo", (_req, res) => {
    res.status(403).json({
      error: "Passwordless demo login is disabled. Sign in with your account credentials.",
    });
  });

  router.post("/auth/demo-super-admin", (_req, res) => {
    res.status(403).json({
      error: "Passwordless Super Admin login is disabled. Sign in with your credentials.",
    });
  });

  router.post("/auth/logout", (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.post("/auth/ws-ticket", async (req, res) => {
    try {
      const user = await requireSession(req);
      const ticket = createWsTicket(user.id);
      res.json({ ticket });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Pusher Private & Presence Channel Authorization
  // ---------------------------------------------------------------------------
  router.post("/pusher/auth", async (req, res) => {
    try {
      const pusher = getPusherServer();
      if (!pusher) {
        throw new ApiError(501, "Pusher is not configured; using built-in WebSocket");
      }
      const socketId = String(req.body?.socket_id || "");
      const channelName = String(req.body?.channel_name || "");
      const match = channelName.match(/^(?:private|presence)-board-([a-zA-Z0-9_-]+)$/);
      if (!socketId || !match) {
        throw new ApiError(400, "Invalid Pusher channel or socket ID");
      }

      const boardId = match[1];
      const { user, role } = await requireBoardRole(req, boardId, "VIEWER");

      if (channelName.startsWith("presence-")) {
        const authResponse = pusher.authorizeChannel(socketId, channelName, {
          user_id: user.id,
          user_info: {
            name: user.name,
            email: user.email,
            role,
          },
        });
        res.json(authResponse);
      } else {
        const authResponse = pusher.authorizeChannel(socketId, channelName);
        res.json(authResponse);
      }
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Workspaces, Members & Invites
  // ---------------------------------------------------------------------------
  router.get("/workspaces", async (req, res) => {
    try {
      const user = await requireSession(req);
      const workspaces = await store.listWorkspacesForUser(user.id);
      res.json({ workspaces });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.post("/workspaces", async (req, res) => {
    try {
      const user = await requireSession(req);
      const { name, description } = createWorkspaceSchema.parse(req.body);
      const now = new Date().toISOString();

      const ws = await store.createWorkspace({
        id: newId(),
        name,
        slug: slugifyWorkspace(name),
        description: description || null,
        ownerId: user.id,
        createdAt: now,
        updatedAt: now,
      });

      await store.createMember({
        id: newId(),
        role: "ADMIN",
        userId: user.id,
        workspaceId: ws.id,
        joinedAt: now,
      });

      const board = await store.createBoard({
        id: newId(),
        title: "Project Board",
        description: "Workspace Kanban board",
        workspaceId: ws.id,
        taskSeq: 0,
        createdAt: now,
        updatedAt: now,
      });

      await Promise.all([
        store.createColumn({
          id: newId(),
          title: "To Do",
          position: 1000,
          color: "#64748b",
          boardId: board.id,
          createdAt: now,
          updatedAt: now,
        }),
        store.createColumn({
          id: newId(),
          title: "In Progress",
          position: 2000,
          color: "#2563eb",
          boardId: board.id,
          createdAt: now,
          updatedAt: now,
        }),
        store.createColumn({
          id: newId(),
          title: "Review",
          position: 3000,
          color: "#d97706",
          boardId: board.id,
          createdAt: now,
          updatedAt: now,
        }),
        store.createColumn({
          id: newId(),
          title: "Done",
          position: 4000,
          color: "#16a34a",
          boardId: board.id,
          createdAt: now,
          updatedAt: now,
        }),
      ]);

      await store.createActivity({
        id: newId(),
        action: "WORKSPACE_CREATED",
        entityType: "WORKSPACE",
        entityId: ws.id,
        entityTitle: ws.name,
        message: `created workspace "${ws.name}"`,
        workspaceId: ws.id,
        boardId: board.id,
        actorId: user.id,
        createdAt: now,
      });

      res.status(201).json({ workspace: ws, defaultBoardId: board.id });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get("/workspaces/:workspaceId", async (req, res) => {
    try {
      const { workspaceId } = req.params;
      const { workspace, role } = await requireWorkspaceRole(req, workspaceId, "VIEWER");
      const [members, invites, activities] = await Promise.all([
        store.listWorkspaceMembers(workspaceId),
        role === "ADMIN" ? store.listActiveInvites(workspaceId) : Promise.resolve([]),
        store.listActivities(workspaceId, undefined, 50),
      ]);
      res.json({ workspace, currentUserRole: role, members, invites, activities });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.patch("/workspaces/:workspaceId", async (req, res) => {
    try {
      const { workspaceId } = req.params;
      await requireWorkspaceRole(req, workspaceId, "ADMIN");
      const patch = updateWorkspaceSchema.parse(req.body);
      const updated = await store.updateWorkspace(workspaceId, {
        ...patch,
        updatedAt: new Date().toISOString(),
      });
      res.json({ workspace: updated });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.post("/workspaces/:workspaceId/invites", async (req, res) => {
    try {
      const { workspaceId } = req.params;
      const { user } = await requireWorkspaceRole(req, workspaceId, "ADMIN");
      const { email, role } = createInviteSchema.parse(req.body);
      const cleanEmail = email ? email.trim().toLowerCase() : null;
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

      const invite = await store.createInvite({
        id: newId(),
        workspaceId,
        email: cleanEmail,
        token: crypto.randomBytes(24).toString("hex"),
        role,
        invitedById: user.id,
        expiresAt,
        acceptedAt: null,
        createdAt: now.toISOString(),
      });

      await store.createActivity({
        id: newId(),
        action: "MEMBER_INVITED",
        entityType: "MEMBER",
        entityId: invite.id,
        entityTitle: cleanEmail || "Invite Link",
        message: cleanEmail
          ? `invited ${cleanEmail} as ${role}`
          : `generated a ${role} invite link`,
        workspaceId,
        boardId: null,
        actorId: user.id,
        createdAt: now.toISOString(),
      });

      res.status(201).json({ invite });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.delete("/workspaces/:workspaceId/invites/:inviteId", async (req, res) => {
    try {
      const { workspaceId, inviteId } = req.params;
      await requireWorkspaceRole(req, workspaceId, "ADMIN");
      await store.deleteInvite(inviteId, workspaceId);
      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.patch("/workspaces/:workspaceId/members/:memberId", async (req, res) => {
    try {
      const { workspaceId, memberId } = req.params;
      const { user } = await requireWorkspaceRole(req, workspaceId, "ADMIN");
      const { role } = updateMemberRoleSchema.parse(req.body);

      const target = await store.findMemberById(memberId, workspaceId);
      if (!target) throw new ApiError(404, "Member not found");

      if (target.role === "ADMIN" && role !== "ADMIN") {
        const adminCount = await store.countAdmins(workspaceId);
        if (adminCount <= 1) {
          throw new ApiError(400, "Workspace must have at least one ADMIN");
        }
      }

      const updated = await store.updateMemberRole(memberId, role);
      const targetUser = await store.findUserById(target.userId);

      await store.createActivity({
        id: newId(),
        action: "MEMBER_ROLE_UPDATED",
        entityType: "MEMBER",
        entityId: memberId,
        entityTitle: targetUser?.name || "Member",
        message: `updated ${targetUser?.name || "member"}'s role to ${role}`,
        workspaceId,
        boardId: null,
        actorId: user.id,
        createdAt: new Date().toISOString(),
      });

      res.json({ member: updated });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.delete("/workspaces/:workspaceId/members/:memberId", async (req, res) => {
    try {
      const { workspaceId, memberId } = req.params;
      const { user, member: currentMember } = await requireWorkspaceRole(
        req,
        workspaceId,
        "VIEWER"
      );

      const target = await store.findMemberById(memberId, workspaceId);
      if (!target) throw new ApiError(404, "Member not found");

      const isSelf = target.userId === user.id;
      if (!isSelf && currentMember.role !== "ADMIN") {
        throw new ApiError(403, "Only admins can remove other members");
      }

      if (target.role === "ADMIN") {
        const adminCount = await store.countAdmins(workspaceId);
        if (adminCount <= 1) {
          throw new ApiError(400, "Cannot remove the sole ADMIN from a workspace");
        }
      }

      const targetUser = await store.findUserById(target.userId);
      await store.deleteMember(memberId);

      await store.createActivity({
        id: newId(),
        action: "MEMBER_REMOVED",
        entityType: "MEMBER",
        entityId: memberId,
        entityTitle: targetUser?.name || "Member",
        message: isSelf
          ? "left the workspace"
          : `removed ${targetUser?.name || "member"} from workspace`,
        workspaceId,
        boardId: null,
        actorId: user.id,
        createdAt: new Date().toISOString(),
      });

      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get("/invites/:token", async (req, res) => {
    try {
      const invite = await store.findInviteByToken(req.params.token);
      if (!invite || invite.expiresAt < new Date().toISOString()) {
        throw new ApiError(404, "This invitation is invalid or has expired");
      }
      if (invite.email && invite.acceptedAt) {
        throw new ApiError(410, "This invitation has already been used");
      }
      const workspace = await store.findWorkspaceById(invite.workspaceId);
      if (!workspace) throw new ApiError(404, "Workspace no longer exists");

      res.json({
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        role: invite.role,
        restrictedEmail: invite.email,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.post("/invites/:token/accept", async (req, res) => {
    try {
      const user = await requireSession(req);
      const invite = await store.findInviteByToken(req.params.token);
      const now = new Date().toISOString();

      if (!invite || invite.expiresAt < now) {
        throw new ApiError(404, "This invitation is invalid or has expired");
      }
      if (invite.email && invite.acceptedAt) {
        throw new ApiError(410, "This invitation has already been used");
      }
      if (invite.email && user.email.toLowerCase() !== invite.email.toLowerCase()) {
        throw new ApiError(403, `This invitation is restricted to ${invite.email}`);
      }

      const workspace = await store.findWorkspaceById(invite.workspaceId);
      if (!workspace) throw new ApiError(404, "Workspace not found");

      const existingMember = await store.findMember(user.id, invite.workspaceId);
      if (!existingMember) {
        await store.createMember({
          id: newId(),
          role: invite.role as Role,
          userId: user.id,
          workspaceId: invite.workspaceId,
          joinedAt: now,
        });
        await store.createActivity({
          id: newId(),
          action: "MEMBER_JOINED",
          entityType: "MEMBER",
          entityId: user.id,
          entityTitle: user.name,
          message: `joined workspace as ${invite.role}`,
          workspaceId: invite.workspaceId,
          boardId: null,
          actorId: user.id,
          createdAt: now,
        });
      }

      if (invite.email) {
        await store.markInviteAccepted(invite.id);
      }

      res.json({ workspaceId: workspace.id, workspaceName: workspace.name });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Boards
  // ---------------------------------------------------------------------------
  router.post("/boards", async (req, res) => {
    try {
      const { workspaceId, title, description } = createBoardSchema.parse(req.body);
      const { user } = await requireWorkspaceRole(req, workspaceId, "ADMIN");
      const now = new Date().toISOString();

      const board = await store.createBoard({
        id: newId(),
        title,
        description: description || null,
        workspaceId,
        taskSeq: 0,
        createdAt: now,
        updatedAt: now,
      });

      await Promise.all([
        store.createColumn({
          id: newId(),
          title: "To Do",
          position: 1000,
          color: "#64748b",
          boardId: board.id,
          createdAt: now,
          updatedAt: now,
        }),
        store.createColumn({
          id: newId(),
          title: "In Progress",
          position: 2000,
          color: "#2563eb",
          boardId: board.id,
          createdAt: now,
          updatedAt: now,
        }),
        store.createColumn({
          id: newId(),
          title: "Done",
          position: 3000,
          color: "#16a34a",
          boardId: board.id,
          createdAt: now,
          updatedAt: now,
        }),
      ]);

      await store.createActivity({
        id: newId(),
        action: "BOARD_CREATED",
        entityType: "BOARD",
        entityId: board.id,
        entityTitle: board.title,
        message: `created board "${board.title}"`,
        workspaceId,
        boardId: board.id,
        actorId: user.id,
        createdAt: now,
      });

      res.status(201).json({ board });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get("/boards/:boardId", async (req, res) => {
    try {
      const { boardId } = req.params;
      const { board, workspace, role } = await requireBoardRole(req, boardId, "VIEWER");

      const [columns, tasks, members, activities] = await Promise.all([
        store.listColumns(boardId),
        store.listTasks(boardId),
        store.listWorkspaceMembers(workspace.id),
        store.listActivities(workspace.id, boardId, 40),
      ]);

      const detail: BoardDetailDTO = {
        id: board.id,
        title: board.title,
        description: board.description,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        workspaceSlug: workspace.slug,
        currentUserRole: role,
        columns,
        tasks,
        members,
        activities,
      };

      res.json({ board: detail });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Columns CRUD
  // ---------------------------------------------------------------------------
  router.post("/columns", async (req, res) => {
    try {
      const { boardId, title, color } = createColumnSchema.parse(req.body);
      const { user, board } = await requireBoardRole(req, boardId, "EDITOR");
      const existingCols = await store.listColumns(boardId);
      const maxPos = existingCols.reduce((m, c) => Math.max(m, c.position), 0);
      const now = new Date().toISOString();

      const column = await store.createColumn({
        id: newId(),
        title,
        position: maxPos + 1000,
        color: color || "#64748b",
        boardId,
        createdAt: now,
        updatedAt: now,
      });

      const activity = await store.createActivity({
        id: newId(),
        action: "COLUMN_CREATED",
        entityType: "COLUMN",
        entityId: column.id,
        entityTitle: column.title,
        message: `added column "${column.title}"`,
        workspaceId: board.workspaceId,
        boardId,
        actorId: user.id,
        createdAt: now,
      });

      await broadcastBoardEvent(boardId, {
        type: "column:created",
        actorId: user.id,
        column,
        activity,
      });

      res.status(201).json({ column, activity });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.patch("/columns/:columnId", async (req, res) => {
    try {
      const { columnId } = req.params;
      const existing = await store.findColumnById(columnId);
      if (!existing) throw new ApiError(404, "Column not found");

      const { user, board } = await requireBoardRole(req, existing.boardId, "EDITOR");
      const patch = updateColumnSchema.parse(req.body);
      const now = new Date().toISOString();

      const updated = await store.updateColumn(columnId, {
        ...patch,
        updatedAt: now,
      });
      if (!updated) throw new ApiError(404, "Column not found");

      let activity = undefined;
      if (patch.title && patch.title !== existing.title) {
        activity = await store.createActivity({
          id: newId(),
          action: "COLUMN_RENAMED",
          entityType: "COLUMN",
          entityId: updated.id,
          entityTitle: updated.title,
          message: `renamed column "${existing.title}" to "${updated.title}"`,
          workspaceId: board.workspaceId,
          boardId: board.id,
          actorId: user.id,
          createdAt: now,
        });
      } else if (typeof patch.position === "number") {
        activity = await store.createActivity({
          id: newId(),
          action: "COLUMN_REORDERED",
          entityType: "COLUMN",
          entityId: updated.id,
          entityTitle: updated.title,
          message: `reordered column "${updated.title}"`,
          workspaceId: board.workspaceId,
          boardId: board.id,
          actorId: user.id,
          createdAt: now,
        });
      }

      await broadcastBoardEvent(board.id, {
        type: "column:updated",
        actorId: user.id,
        column: updated,
        activity,
      });

      res.json({ column: updated, activity });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.delete("/columns/:columnId", async (req, res) => {
    try {
      const { columnId } = req.params;
      const existing = await store.findColumnById(columnId);
      if (!existing) throw new ApiError(404, "Column not found");

      const { user, board } = await requireBoardRole(req, existing.boardId, "EDITOR");
      await store.deleteColumn(columnId);

      const activity = await store.createActivity({
        id: newId(),
        action: "COLUMN_DELETED",
        entityType: "COLUMN",
        entityId: existing.id,
        entityTitle: existing.title,
        message: `deleted column "${existing.title}"`,
        workspaceId: board.workspaceId,
        boardId: board.id,
        actorId: user.id,
        createdAt: new Date().toISOString(),
      });

      await broadcastBoardEvent(board.id, {
        type: "column:deleted",
        actorId: user.id,
        columnId,
        activity,
      });

      res.json({ deleted: true, activity });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Tasks CRUD & Optimistic Reorder
  // ---------------------------------------------------------------------------
  router.post("/tasks", async (req, res) => {
    try {
      const data = createTaskSchema.parse(req.body);
      const { user, board } = await requireBoardRole(req, data.boardId, "EDITOR");

      const col = await store.findColumnById(data.columnId);
      if (!col || col.boardId !== data.boardId) {
        throw new ApiError(400, "Target column does not belong to this board");
      }

      if (data.assigneeId) {
        const assigneeMember = await store.findMember(data.assigneeId, board.workspaceId);
        if (!assigneeMember) {
          throw new ApiError(400, "Assignee is not a member of this workspace");
        }
      }

      const boardTasks = await store.listTasks(data.boardId);
      const colTasks = boardTasks.filter((t) => t.columnId === data.columnId);
      const maxPos = colTasks.reduce((m, t) => Math.max(m, t.position), 0);
      const now = new Date().toISOString();
      const key = await store.nextTaskKey(data.boardId);

      const createdRecord = await store.createTask({
        id: newId(),
        key,
        title: data.title,
        description: data.description || null,
        position: maxPos + 1000,
        priority: data.priority as Priority,
        labels: data.labels,
        dueDate: data.dueDate || null,
        columnId: data.columnId,
        boardId: data.boardId,
        assigneeId: data.assigneeId ?? null,
        creatorId: user.id,
        createdAt: now,
        updatedAt: now,
      });

      const task = await store.hydrateTask(createdRecord);

      const activity = await store.createActivity({
        id: newId(),
        action: "TASK_CREATED",
        entityType: "TASK",
        entityId: task.id,
        entityTitle: task.title,
        message: `created "${task.title}" in ${col.title}`,
        workspaceId: board.workspaceId,
        boardId: board.id,
        actorId: user.id,
        createdAt: now,
      });

      await broadcastBoardEvent(board.id, {
        type: "task:created",
        actorId: user.id,
        task,
        activity,
      });

      res.status(201).json({ task, activity });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.patch("/tasks/reorder", async (req, res) => {
    try {
      const { taskId, targetColumnId, position } = reorderTaskSchema.parse(req.body);
      const existing = await store.findTaskById(taskId);
      if (!existing) throw new ApiError(404, "Task not found");

      const { user, board } = await requireBoardRole(req, existing.boardId, "EDITOR");
      const targetCol = await store.findColumnById(targetColumnId);
      if (!targetCol || targetCol.boardId !== existing.boardId) {
        throw new ApiError(400, "Invalid target column");
      }

      const now = new Date().toISOString();
      const updated = await store.updateTask(taskId, {
        columnId: targetColumnId,
        position,
        updatedAt: now,
      });
      if (!updated) throw new ApiError(404, "Task not found");

      let activity = undefined;
      if (existing.columnId !== targetColumnId) {
        activity = await store.createActivity({
          id: newId(),
          action: "TASK_MOVED",
          entityType: "TASK",
          entityId: updated.id,
          entityTitle: updated.title,
          message: `moved "${updated.title}" to ${targetCol.title}`,
          workspaceId: board.workspaceId,
          boardId: board.id,
          actorId: user.id,
          createdAt: now,
        });
      }

      await broadcastBoardEvent(board.id, {
        type: "task:moved",
        actorId: user.id,
        taskId: updated.id,
        columnId: targetColumnId,
        position,
        activity,
      });

      res.json({ task: await store.hydrateTask(updated), activity });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.patch("/tasks/:taskId", async (req, res) => {
    try {
      const { taskId } = req.params;
      const existing = await store.findTaskById(taskId);
      if (!existing) throw new ApiError(404, "Task not found");

      const { user, board } = await requireBoardRole(req, existing.boardId, "EDITOR");
      const patch = updateTaskSchema.parse(req.body);

      if (patch.assigneeId) {
        const assigneeMember = await store.findMember(patch.assigneeId, board.workspaceId);
        if (!assigneeMember) {
          throw new ApiError(400, "Assignee must be a workspace member");
        }
      }

      const now = new Date().toISOString();
      const updatedRecord = await store.updateTask(taskId, {
        ...patch,
        updatedAt: now,
      });
      if (!updatedRecord) throw new ApiError(404, "Task not found");

      const task = await store.hydrateTask(updatedRecord);

      const assigneeChanged =
        patch.assigneeId !== undefined && patch.assigneeId !== existing.assigneeId;

      const activity = await store.createActivity({
        id: newId(),
        action: assigneeChanged ? "TASK_ASSIGNED" : "TASK_UPDATED",
        entityType: "TASK",
        entityId: task.id,
        entityTitle: task.title,
        message: assigneeChanged
          ? task.assignee
            ? `assigned "${task.title}" to ${task.assignee.name}`
            : `unassigned "${task.title}"`
          : `updated "${task.title}"`,
        workspaceId: board.workspaceId,
        boardId: board.id,
        actorId: user.id,
        createdAt: now,
      });

      await broadcastBoardEvent(board.id, {
        type: "task:updated",
        actorId: user.id,
        task,
        activity,
      });

      res.json({ task, activity });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.delete("/tasks/:taskId", async (req, res) => {
    try {
      const { taskId } = req.params;
      const existing = await store.findTaskById(taskId);
      if (!existing) throw new ApiError(404, "Task not found");

      const { user, board } = await requireBoardRole(req, existing.boardId, "EDITOR");
      await store.deleteTask(taskId);

      const activity = await store.createActivity({
        id: newId(),
        action: "TASK_DELETED",
        entityType: "TASK",
        entityId: existing.id,
        entityTitle: existing.title,
        message: `deleted "${existing.title}"`,
        workspaceId: board.workspaceId,
        boardId: board.id,
        actorId: user.id,
        createdAt: new Date().toISOString(),
      });

      await broadcastBoardEvent(board.id, {
        type: "task:deleted",
        actorId: user.id,
        taskId,
        activity,
      });

      res.json({ deleted: true, activity });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.use("/admin", createAdminRouter());

  return router;
}
