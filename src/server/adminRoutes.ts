import express from "express";
import { z } from "zod";
import {
  ApiError,
  extractClientMetadata,
  handleApiError,
  requireSuperAdmin,
} from "./permissions.ts";
import { newId, store, toPublicUser } from "./store.ts";

const updateUserSchema = z.object({
  platformRole: z.enum(["SUPER_ADMIN", "ADMIN", "MEMBER"]).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
});

const systemConfigSchema = z.object({
  enableNewSignups: z.boolean().optional(),
  enableGuestDemo: z.boolean().optional(),
  maintenanceMode: z.boolean().optional(),
});

export function createAdminRouter() {
  const router = express.Router();

  // All /api/admin routes require SUPER_ADMIN clearance
  router.get("/overview", async (req, res) => {
    try {
      await requireSuperAdmin(req);
      const overview = await store.getAdminOverview();
      res.json({ overview });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get("/users", async (req, res) => {
    try {
      await requireSuperAdmin(req);
      const users = await store.listAllUsersAdmin();
      res.json({ users });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.patch("/users/:userId", async (req, res) => {
    try {
      const actor = await requireSuperAdmin(req);
      const { userId } = req.params;
      const patch = updateUserSchema.parse(req.body);
      const target = await store.findUserById(userId);
      if (!target) throw new ApiError(404, "User not found");

      if (userId === actor.id) {
        if (patch.status === "SUSPENDED") {
          throw new ApiError(400, "You cannot suspend your own Super Admin account");
        }
        if (patch.platformRole && patch.platformRole !== "SUPER_ADMIN") {
          throw new ApiError(400, "You cannot demote your own Super Admin role");
        }
      }

      if (
        target.platformRole === "SUPER_ADMIN" &&
        ((patch.platformRole && patch.platformRole !== "SUPER_ADMIN") ||
          patch.status === "SUSPENDED")
      ) {
        const superCount = await store.countSuperAdmins();
        if (superCount <= 1) {
          throw new ApiError(400, "Platform must retain at least one active Super Admin");
        }
      }

      const updated = await store.updateUserAdmin(userId, patch);
      if (!updated) throw new ApiError(404, "User not found");

      const meta = extractClientMetadata(req);
      const now = new Date().toISOString();

      if (patch.platformRole && patch.platformRole !== target.platformRole) {
        await store.createSecurityLog({
          id: newId(),
          eventType: "ROLE_CHANGE",
          severity: patch.platformRole === "SUPER_ADMIN" ? "CRITICAL" : "WARNING",
          actorId: actor.id,
          actorEmail: actor.email,
          target: updated.email,
          details: `Changed platform role from ${target.platformRole} to ${patch.platformRole}`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          createdAt: now,
        });
      }

      if (patch.status && patch.status !== target.status) {
        await store.createSecurityLog({
          id: newId(),
          eventType: patch.status === "SUSPENDED" ? "USER_SUSPENDED" : "USER_UNSUSPENDED",
          severity: patch.status === "SUSPENDED" ? "CRITICAL" : "INFO",
          actorId: actor.id,
          actorEmail: actor.email,
          target: updated.email,
          details:
            patch.status === "SUSPENDED"
              ? `Suspended account access for ${updated.email}`
              : `Restored account access for ${updated.email}`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          createdAt: now,
        });
      }

      res.json({ user: toPublicUser(updated) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.delete("/users/:userId", async (req, res) => {
    try {
      const actor = await requireSuperAdmin(req);
      const { userId } = req.params;
      if (userId === actor.id) {
        throw new ApiError(400, "You cannot delete your own active Super Admin account");
      }

      const target = await store.findUserById(userId);
      if (!target) throw new ApiError(404, "User not found");

      if (target.platformRole === "SUPER_ADMIN") {
        const superCount = await store.countSuperAdmins();
        if (superCount <= 1) {
          throw new ApiError(400, "Platform must retain at least one active Super Admin");
        }
      }

      await store.deleteUserAdmin(userId);

      const meta = extractClientMetadata(req);
      await store.createSecurityLog({
        id: newId(),
        eventType: "USER_DELETED",
        severity: "CRITICAL",
        actorId: actor.id,
        actorEmail: actor.email,
        target: target.email,
        details: `Permanently deleted user account ${target.name} (${target.email})`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        createdAt: new Date().toISOString(),
      });

      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get("/workspaces", async (req, res) => {
    try {
      await requireSuperAdmin(req);
      const workspaces = await store.listAllWorkspacesAdmin();
      res.json({ workspaces });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get("/workspaces/:workspaceId/inspect", async (req, res) => {
    try {
      await requireSuperAdmin(req);
      const detail = await store.inspectWorkspaceAdmin(req.params.workspaceId);
      if (!detail) throw new ApiError(404, "Workspace not found");
      res.json({ detail });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.delete("/workspaces/:workspaceId", async (req, res) => {
    try {
      const actor = await requireSuperAdmin(req);
      const { workspaceId } = req.params;
      const ws = await store.findWorkspaceById(workspaceId);
      if (!ws) throw new ApiError(404, "Workspace not found");

      await store.deleteWorkspaceAdmin(workspaceId);

      const meta = extractClientMetadata(req);
      await store.createSecurityLog({
        id: newId(),
        eventType: "WORKSPACE_DELETED",
        severity: "CRITICAL",
        actorId: actor.id,
        actorEmail: actor.email,
        target: ws.name,
        details: `Deleted workspace "${ws.name}" (${ws.slug}) and all contained boards/tasks`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        createdAt: new Date().toISOString(),
      });

      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get("/audit-logs", async (req, res) => {
    try {
      await requireSuperAdmin(req);
      const logs = await store.listSecurityLogs(250);
      res.json({ logs });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.patch("/system-config", async (req, res) => {
    try {
      const actor = await requireSuperAdmin(req);
      const patch = systemConfigSchema.parse(req.body);
      const config = await store.updateSystemConfig(patch, actor.email);

      const meta = extractClientMetadata(req);
      const changes: string[] = [];
      if (patch.enableNewSignups !== undefined) {
        changes.push(`New Signups: ${patch.enableNewSignups ? "ON" : "OFF"}`);
      }
      if (patch.enableGuestDemo !== undefined) {
        changes.push(`Guest Demo Mode: ${patch.enableGuestDemo ? "ON" : "OFF"}`);
      }
      if (patch.maintenanceMode !== undefined) {
        changes.push(`Maintenance Mode: ${patch.maintenanceMode ? "ON" : "OFF"}`);
      }

      await store.createSecurityLog({
        id: newId(),
        eventType: "SYSTEM_CONFIG_UPDATED",
        severity: patch.maintenanceMode ? "WARNING" : "INFO",
        actorId: actor.id,
        actorEmail: actor.email,
        target: "Global System Switches",
        details: changes.join(", ") || "Updated system configuration",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        createdAt: new Date().toISOString(),
      });

      res.json({ systemConfig: config });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  return router;
}
