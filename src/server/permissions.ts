import type { Request, Response } from "express";
import { ZodError } from "zod";
import type { Role } from "../shared/types.ts";
import { extractAuthToken, verifySessionToken } from "./auth.ts";
import { store, toPublicUser } from "./store.ts";

const ROLE_WEIGHT: Record<Role, number> = {
  VIEWER: 1,
  EDITOR: 2,
  ADMIN: 3,
};

const lastActiveTouchCache = new Map<string, number>();

export class ApiError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function extractClientMetadata(req: Request): { ipAddress: string; userAgent: string } {
  const forwarded = req.headers["x-forwarded-for"];
  const rawIp =
    (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0]) ||
    req.ip ||
    "127.0.0.1";
  const ipAddress = rawIp.trim().replace(/^::ffff:/, "");

  const ua = String(req.headers["user-agent"] || "Unknown Browser");
  let browser = "Browser";
  if (ua.includes("Edg/")) browser = "Edge";
  else if (ua.includes("Chrome/")) browser = "Chrome";
  else if (ua.includes("Firefox/")) browser = "Firefox";
  else if (ua.includes("Safari/")) browser = "Safari";

  let os = "Unknown OS";
  if (ua.includes("Mac OS")) os = "macOS";
  else if (ua.includes("Windows")) os = "Windows";
  else if (ua.includes("Linux")) os = "Linux";
  else if (ua.includes("iPhone") || ua.includes("Android")) os = "Mobile";

  return { ipAddress, userAgent: `${browser} / ${os}` };
}

export function assertSameOriginOrHeader(req: Request): void {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    return;
  }
  if (req.headers.authorization?.startsWith("Bearer ")) {
    return;
  }
  const xrw = req.headers["x-requested-with"];
  if (xrw === "Korynx") {
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers["x-forwarded-host"] as string) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return;
    } catch {
      // fall through
    }
  }
  throw new ApiError(403, "Invalid request origin");
}

export async function requireSession(req: Request) {
  const token = extractAuthToken(req);
  const userId = verifySessionToken(token ?? undefined);
  if (!userId) {
    throw new ApiError(401, "Authentication required");
  }
  const user = await store.findUserById(userId);
  if (!user) {
    throw new ApiError(401, "Session expired or invalid");
  }
  if (user.status === "SUSPENDED") {
    throw new ApiError(403, "This account has been suspended by a Super Admin");
  }

  const now = Date.now();
  const lastTouch = lastActiveTouchCache.get(user.id) || 0;
  if (now - lastTouch > 60000) {
    lastActiveTouchCache.set(user.id, now);
    void store.touchUserLastActive(user.id);
  }

  return toPublicUser(user);
}

export async function requireSuperAdmin(req: Request) {
  const user = await requireSession(req);
  if (user.platformRole !== "SUPER_ADMIN") {
    throw new ApiError(403, "Super Admin clearance required");
  }
  return user;
}

export async function requireWorkspaceRole(
  req: Request,
  workspaceId: string,
  minimumRole: Role = "VIEWER"
) {
  const user = await requireSession(req);

  if (req.method !== "GET" && user.platformRole !== "SUPER_ADMIN") {
    const config = await store.getSystemConfig();
    if (config.maintenanceMode) {
      throw new ApiError(503, "Platform is currently in Maintenance Mode (read-only)");
    }
  }

  const workspace = await store.findWorkspaceById(workspaceId);
  if (!workspace) {
    throw new ApiError(404, "Workspace not found");
  }

  const member = await store.findMember(user.id, workspaceId);
  if (!member) {
    throw new ApiError(403, "You do not have access to this workspace");
  }

  if (ROLE_WEIGHT[member.role] < ROLE_WEIGHT[minimumRole]) {
    throw new ApiError(403, `Requires ${minimumRole} permissions`);
  }

  return { user, workspace, member, role: member.role };
}

export async function requireBoardRole(
  req: Request,
  boardId: string,
  minimumRole: Role = "VIEWER"
) {
  const board = await store.findBoardById(boardId);
  if (!board) {
    throw new ApiError(404, "Board not found");
  }

  const access = await requireWorkspaceRole(req, board.workspaceId, minimumRole);
  return { ...access, board };
}

export function handleApiError(res: Response, error: unknown): void {
  if (error instanceof ApiError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    res.status(400).json({
      error: firstIssue?.message || "Invalid request payload",
      details: error.flatten().fieldErrors,
    });
    return;
  }
  console.error("[KORYNX_API_ERROR]", error);
  res.status(500).json({ error: "Internal server error" });
}
