import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { MongoClient, type Db, type Collection } from "mongodb";
import type {
  ActivityAction,
  ActivityLogDTO,
  AdminOverviewDTO,
  AdminUserDTO,
  AdminWorkspaceDTO,
  AdminWorkspaceInspectDTO,
  ColumnDTO,
  PlatformRole,
  Priority,
  PublicUser,
  Role,
  SecurityAuditLogDTO,
  SystemConfigDTO,
  TaskDTO,
  UserStatus,
  WorkspaceInviteDTO,
  WorkspaceMemberDTO,
} from "../shared/types.ts";

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  image: string | null;
  passwordHash: string | null;
  isDemo: boolean;
  platformRole: PlatformRole;
  status: UserStatus;
  lastActiveAt: string;
  createdAt: string;
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberRecord {
  id: string;
  role: Role;
  userId: string;
  workspaceId: string;
  joinedAt: string;
}

export interface InviteRecord {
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

export interface BoardRecord {
  id: string;
  title: string;
  description: string | null;
  workspaceId: string;
  taskSeq: number;
  createdAt: string;
  updatedAt: string;
}

export interface ColumnRecord {
  id: string;
  title: string;
  position: number;
  color: string | null;
  boardId: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskRecord {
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
  creatorId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityRecord {
  id: string;
  action: ActivityAction;
  entityType: string;
  entityId: string;
  entityTitle: string;
  message: string;
  workspaceId: string;
  boardId: string | null;
  actorId: string;
  createdAt: string;
}

interface DbSnapshot {
  users: UserRecord[];
  workspaces: WorkspaceRecord[];
  members: MemberRecord[];
  invites: InviteRecord[];
  boards: BoardRecord[];
  columns: ColumnRecord[];
  tasks: TaskRecord[];
  activities: ActivityRecord[];
  securityLogs: SecurityAuditLogDTO[];
  systemConfig: SystemConfigDTO;
}

const DATA_DIR = path.resolve(process.cwd(), ".korynx-data");
const DATA_FILE = path.join(DATA_DIR, "db.json");

let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let mongoConnectPromise: Promise<Db | null> | null = null;
let mongoRetryAfter = 0;
let mongoWarned = false;
let writeQueue: Promise<void> = Promise.resolve();
let memorySnapshot: DbSnapshot | null = null;

export function newId(): string {
  return crypto.randomBytes(12).toString("hex");
}

function defaultSystemConfig(): SystemConfigDTO {
  return {
    id: "global",
    enableNewSignups: true,
    enableGuestDemo: false,
    maintenanceMode: false,
    updatedAt: new Date().toISOString(),
    updatedByEmail: null,
  };
}

export function normalizeUser(u: UserRecord): UserRecord {
  return {
    ...u,
    platformRole: u.platformRole || "MEMBER",
    status: u.status || "ACTIVE",
    lastActiveAt: u.lastActiveAt || u.createdAt || new Date().toISOString(),
  };
}

export function toPublicUser(u: UserRecord): PublicUser {
  const norm = normalizeUser(u);
  return {
    id: norm.id,
    name: norm.name,
    email: norm.email,
    image: norm.image,
    isDemo: norm.isDemo,
    platformRole: norm.platformRole,
    status: norm.status,
    lastActiveAt: norm.lastActiveAt,
  };
}

function createEmptySnapshot(): DbSnapshot {
  return {
    users: [],
    workspaces: [],
    members: [],
    invites: [],
    boards: [],
    columns: [],
    tasks: [],
    activities: [],
    securityLogs: [],
    systemConfig: defaultSystemConfig(),
  };
}

function isPlaceholderMongoUri(uri: string): boolean {
  const lower = uri.toLowerCase();
  return (
    lower.includes("<password>") ||
    lower.includes("<username>") ||
    lower.includes("my_database_url") ||
    /@cluster0\.mongodb\.net(?:\/|\?|$)/i.test(uri)
  );
}

async function getMongo(): Promise<Db | null> {
  const uri = (process.env.DATABASE_URL || process.env.MONGODB_URI || "").trim();
  if (!uri || !uri.startsWith("mongodb") || isPlaceholderMongoUri(uri)) {
    return null;
  }
  if (mongoDb) return mongoDb;
  if (Date.now() < mongoRetryAfter) return null;
  if (mongoConnectPromise) return mongoConnectPromise;

  mongoConnectPromise = (async () => {
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 2500,
      connectTimeoutMS: 2500,
    });
    try {
      await client.connect();
      const db = client.db();

      await Promise.all([
        db.collection("users").createIndex({ email: 1 }, { unique: true }),
        db.collection("workspaces").createIndex({ slug: 1 }, { unique: true }),
        db
          .collection("members")
          .createIndex({ userId: 1, workspaceId: 1 }, { unique: true }),
        db.collection("invites").createIndex({ token: 1 }, { unique: true }),
        db.collection("boards").createIndex({ workspaceId: 1 }),
        db.collection("columns").createIndex({ boardId: 1, position: 1 }),
        db.collection("tasks").createIndex({ columnId: 1, position: 1 }),
        db.collection("tasks").createIndex({ boardId: 1 }),
        db.collection("activities").createIndex({ workspaceId: 1, createdAt: -1 }),
        db.collection("securityLogs").createIndex({ createdAt: -1 }),
      ]);

      mongoClient = client;
      mongoDb = db;
      return mongoDb;
    } catch (err) {
      await client.close().catch(() => undefined);
      mongoClient = null;
      mongoDb = null;
      mongoRetryAfter = Date.now() + 5 * 60 * 1000;
      if (!mongoWarned) {
        mongoWarned = true;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `[KORYNX] MongoDB unavailable (${message}); falling back to local persistent storage.`
        );
      }
      return null;
    } finally {
      mongoConnectPromise = null;
    }
  })();

  return mongoConnectPromise;
}

async function loadLocalSnapshot(): Promise<DbSnapshot> {
  if (memorySnapshot) return memorySnapshot;
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<DbSnapshot>;
    memorySnapshot = {
      users: (parsed.users || []).map(normalizeUser),
      workspaces: parsed.workspaces || [],
      members: parsed.members || [],
      invites: parsed.invites || [],
      boards: parsed.boards || [],
      columns: parsed.columns || [],
      tasks: parsed.tasks || [],
      activities: parsed.activities || [],
      securityLogs: parsed.securityLogs || [],
      systemConfig: parsed.systemConfig || defaultSystemConfig(),
    };
    return memorySnapshot;
  } catch {
    memorySnapshot = createEmptySnapshot();
    await persistLocalSnapshot(memorySnapshot);
    return memorySnapshot;
  }
}

async function persistLocalSnapshot(snapshot: DbSnapshot): Promise<void> {
  memorySnapshot = snapshot;
  writeQueue = writeQueue
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
      await fs.writeFile(tmpFile, JSON.stringify(snapshot, null, 2), "utf8");
      await fs.rename(tmpFile, DATA_FILE);
    })
    .catch((err) => {
      console.warn(
        "[KORYNX] Local snapshot disk write skipped:",
        err instanceof Error ? err.message : String(err)
      );
    });
  await writeQueue;
}

const DEFAULT_ADMIN_EMAIL = "admin@korynx.app";
const DEFAULT_ADMIN_PASSWORD = "admin";
const DEFAULT_SUPER_ADMIN_EMAIL = "sam@korynx.app";
const DEFAULT_SUPER_ADMIN_PASSWORD = "sam";

function getCustomAdminConfig() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = (process.env.ADMIN_PASSWORD || "").trim();
  return email && password ? { email, password } : null;
}

function getCustomSuperAdminConfig() {
  const email = (process.env.SUPER_ADMIN_EMAIL || "").trim().toLowerCase();
  const password = (process.env.SUPER_ADMIN_PASSWORD || "").trim();
  return email && password ? { email, password } : null;
}

async function attachUserToAllWorkspaces(userId: string, now: string) {
  const allWorkspaces = await store.listAllWorkspacesRaw();
  for (const ws of allWorkspaces) {
    const member = await store.findMember(userId, ws.id);
    if (!member) {
      await store.createMember({
        id: newId(),
        role: "ADMIN",
        userId,
        workspaceId: ws.id,
        joinedAt: now,
      });
    }
  }
}

async function ensureSeededAccount(opts: {
  email: string;
  password: string;
  name: string;
  platformRole: PlatformRole;
}): Promise<UserRecord> {
  const now = new Date().toISOString();
  const existing = await store.findUserByEmail(opts.email);
  if (existing) {
    const passwordMatches = existing.passwordHash
      ? await bcrypt.compare(opts.password, existing.passwordHash)
      : false;
    if (
      existing.name !== opts.name ||
      existing.platformRole !== opts.platformRole ||
      existing.isDemo ||
      existing.status !== "ACTIVE" ||
      !passwordMatches
    ) {
      const updated = await store.syncSeededUser(existing.id, {
        name: opts.name,
        email: opts.email,
        passwordHash: await bcrypt.hash(opts.password, 10),
        isDemo: false,
        platformRole: opts.platformRole,
        status: "ACTIVE",
      });
      await attachUserToAllWorkspaces(existing.id, now);
      if (updated) return updated;
    }
    await attachUserToAllWorkspaces(existing.id, now);
    return normalizeUser(existing);
  }

  const created = await store.createUser({
    id: newId(),
    name: opts.name,
    email: opts.email,
    image: null,
    passwordHash: await bcrypt.hash(opts.password, 10),
    isDemo: false,
    platformRole: opts.platformRole,
    status: "ACTIVE",
    lastActiveAt: now,
    createdAt: now,
  });
  await attachUserToAllWorkspaces(created.id, now);
  return created;
}

export async function seedSuperAdminAccount(): Promise<UserRecord> {
  const customSuper = getCustomSuperAdminConfig();
  const defaultPass =
    customSuper && customSuper.email === DEFAULT_SUPER_ADMIN_EMAIL
      ? customSuper.password
      : DEFAULT_SUPER_ADMIN_PASSWORD;

  const primarySuper = await ensureSeededAccount({
    email: DEFAULT_SUPER_ADMIN_EMAIL,
    password: defaultPass,
    name: "Sam",
    platformRole: "SUPER_ADMIN",
  });

  if (customSuper && customSuper.email !== DEFAULT_SUPER_ADMIN_EMAIL) {
    await ensureSeededAccount({
      email: customSuper.email,
      password: customSuper.password,
      name: "Platform Super Admin",
      platformRole: "SUPER_ADMIN",
    });
  }

  return primarySuper;
}

export async function seedDemoAccount(): Promise<UserRecord> {
  const customAdmin = getCustomAdminConfig();
  const defaultAdminPass =
    customAdmin && customAdmin.email === DEFAULT_ADMIN_EMAIL
      ? customAdmin.password
      : DEFAULT_ADMIN_PASSWORD;

  const existingDefaultAdmin = await store.findUserByEmail(DEFAULT_ADMIN_EMAIL);
  const existingWorkspaces = await store.listAllWorkspacesRaw();

  if (existingDefaultAdmin || existingWorkspaces.length > 0) {
    const adminUser = await ensureSeededAccount({
      email: DEFAULT_ADMIN_EMAIL,
      password: defaultAdminPass,
      name: "Admin",
      platformRole: "ADMIN",
    });
    if (customAdmin && customAdmin.email !== DEFAULT_ADMIN_EMAIL) {
      await ensureSeededAccount({
        email: customAdmin.email,
        password: customAdmin.password,
        name: "Workspace Admin",
        platformRole: "ADMIN",
      });
    }
    await seedSuperAdminAccount();
    return adminUser;
  }

  const now = new Date().toISOString();
  const demoUser = await store.createUser({
    id: newId(),
    name: "Admin",
    email: DEFAULT_ADMIN_EMAIL,
    image: null,
    passwordHash: await bcrypt.hash(defaultAdminPass, 10),
    isDemo: false,
    platformRole: "ADMIN",
    status: "ACTIVE",
    lastActiveAt: now,
    createdAt: now,
  });

  const maya = await store.createUser({
    id: newId(),
    name: "Maya Lin",
    email: "maya@korynx.app",
    image: null,
    passwordHash: await bcrypt.hash("MayaDemo2026!", 10),
    isDemo: false,
    platformRole: "MEMBER",
    status: "ACTIVE",
    lastActiveAt: new Date(Date.now() - 3600000).toISOString(),
    createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
  });

  const jordan = await store.createUser({
    id: newId(),
    name: "Jordan Vance",
    email: "jordan@korynx.app",
    image: null,
    passwordHash: await bcrypt.hash("JordanDemo2026!", 10),
    isDemo: false,
    platformRole: "MEMBER",
    status: "ACTIVE",
    lastActiveAt: new Date(Date.now() - 7200000).toISOString(),
    createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
  });

  // Seed a realistic workspace if demo user has no workspaces yet
  const wsId = newId();
  const ws = await store.createWorkspace({
    id: wsId,
    name: "Korynx Product Lab",
    slug: "korynx-product-lab",
    description: "Core engineering sprint board and collaborative roadmap.",
    ownerId: demoUser.id,
    createdAt: now,
    updatedAt: now,
  });

  await store.createMember({
    id: newId(),
    role: "ADMIN",
    userId: demoUser.id,
    workspaceId: ws.id,
    joinedAt: now,
  });

  await store.createMember({
    id: newId(),
    role: "EDITOR",
    userId: maya.id,
    workspaceId: ws.id,
    joinedAt: now,
  });

  await store.createMember({
    id: newId(),
    role: "VIEWER",
    userId: jordan.id,
    workspaceId: ws.id,
    joinedAt: now,
  });

  const boardId = newId();
  const board = await store.createBoard({
    id: boardId,
    title: "Q4 Platform Launch",
    description: "Real-time Kanban sync, RBAC hardening, and release milestones",
    workspaceId: ws.id,
    taskSeq: 6,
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
  const colProgress = await store.createColumn({
    id: newId(),
    title: "In Progress",
    position: 2000,
    color: "#2563eb",
    boardId: board.id,
    createdAt: now,
    updatedAt: now,
  });
  const colReview = await store.createColumn({
    id: newId(),
    title: "In Review",
    position: 3000,
    color: "#d97706",
    boardId: board.id,
    createdAt: now,
    updatedAt: now,
  });
  const colDone = await store.createColumn({
    id: newId(),
    title: "Done",
    position: 4000,
    color: "#16a34a",
    boardId: board.id,
    createdAt: now,
    updatedAt: now,
  });

  const sampleTasks: TaskRecord[] = [
    {
      id: newId(),
      key: "KRN-1",
      title: "Configure Pusher Presence Channels",
      description:
        "Broadcast active board viewers and synchronize card movements in real time without polling.",
      position: 1000,
      priority: "HIGH",
      labels: ["realtime", "backend"],
      dueDate: new Date(Date.now() + 2 * 86400000).toISOString(),
      columnId: colTodo.id,
      boardId: board.id,
      assigneeId: demoUser.id,
      creatorId: demoUser.id,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: newId(),
      key: "KRN-2",
      title: "Add keyboard shortcuts for quick task creation",
      description: "Support pressing C inside any column to focus the quick-add input.",
      position: 2000,
      priority: "LOW",
      labels: ["ux"],
      dueDate: null,
      columnId: colTodo.id,
      boardId: board.id,
      assigneeId: null,
      creatorId: demoUser.id,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: newId(),
      key: "KRN-3",
      title: "Optimistic Drag-and-Drop with fractional indexing",
      description:
        "Calculate midpoint position floats when moving cards across columns and roll back cleanly on API failure.",
      position: 1000,
      priority: "URGENT",
      labels: ["frontend", "dnd-kit"],
      dueDate: new Date(Date.now() + 86400000).toISOString(),
      columnId: colProgress.id,
      boardId: board.id,
      assigneeId: demoUser.id,
      creatorId: demoUser.id,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: newId(),
      key: "KRN-4",
      title: "Invite link expiration & single-use email tokens",
      description: "Verify invite token expiry and prevent duplicate workspace memberships.",
      position: 1000,
      priority: "MEDIUM",
      labels: ["auth", "api"],
      dueDate: null,
      columnId: colReview.id,
      boardId: board.id,
      assigneeId: demoUser.id,
      creatorId: demoUser.id,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: newId(),
      key: "KRN-5",
      title: "Enforce ADMIN, EDITOR, VIEWER RBAC guards",
      description: "Validate workspace membership and minimum role on every mutation route.",
      position: 1000,
      priority: "HIGH",
      labels: ["security"],
      dueDate: null,
      columnId: colDone.id,
      boardId: board.id,
      assigneeId: demoUser.id,
      creatorId: demoUser.id,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: newId(),
      key: "KRN-6",
      title: "Design multi-tenant workspace schema",
      description: "Model Users, Workspaces, Members, Boards, Columns, Tasks, and ActivityLogs.",
      position: 2000,
      priority: "MEDIUM",
      labels: ["architecture"],
      dueDate: null,
      columnId: colDone.id,
      boardId: board.id,
      assigneeId: demoUser.id,
      creatorId: demoUser.id,
      createdAt: now,
      updatedAt: now,
    },
  ];

  for (const t of sampleTasks) {
    await store.createTask(t);
  }

  await store.createActivity({
    id: newId(),
    action: "TASK_MOVED",
    entityType: "TASK",
    entityId: sampleTasks[4].id,
    entityTitle: sampleTasks[4].title,
    message: `moved "${sampleTasks[4].title}" to Done`,
    workspaceId: ws.id,
    boardId: board.id,
    actorId: demoUser.id,
    createdAt: now,
  });

  await store.createActivity({
    id: newId(),
    action: "BOARD_CREATED",
    entityType: "BOARD",
    entityId: board.id,
    entityTitle: board.title,
    message: `created board "${board.title}"`,
    workspaceId: ws.id,
    boardId: board.id,
    actorId: demoUser.id,
    createdAt: new Date(Date.now() - 120000).toISOString(),
  });

  // Secondary workspace for Workspace Oversight visibility
  const ws2 = await store.createWorkspace({
    id: newId(),
    name: "Enterprise Design Ops",
    slug: "enterprise-design-ops",
    description: "Design tokens, accessibility audits, and release coordination.",
    ownerId: maya.id,
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    updatedAt: now,
  });
  await store.createMember({
    id: newId(),
    role: "ADMIN",
    userId: maya.id,
    workspaceId: ws2.id,
    joinedAt: now,
  });
  const board2 = await store.createBoard({
    id: newId(),
    title: "Design System v2",
    description: "UI component standardization",
    workspaceId: ws2.id,
    taskSeq: 2,
    createdAt: now,
    updatedAt: now,
  });
  const b2Col = await store.createColumn({
    id: newId(),
    title: "Backlog",
    position: 1000,
    color: "#64748b",
    boardId: board2.id,
    createdAt: now,
    updatedAt: now,
  });
  await store.createTask({
    id: newId(),
    key: "KRN-1",
    title: "Audit contrast ratios for dark mode cards",
    description: "Verify WCAG AA 4.5:1 compliance across Kanban columns.",
    position: 1000,
    priority: "HIGH",
    labels: ["a11y", "design"],
    dueDate: null,
    columnId: b2Col.id,
    boardId: board2.id,
    assigneeId: maya.id,
    creatorId: maya.id,
    createdAt: now,
    updatedAt: now,
  });

  await store.createSecurityLog({
    id: newId(),
    eventType: "USER_REGISTERED",
    severity: "INFO",
    actorId: maya.id,
    actorEmail: maya.email,
    target: ws2.name,
    details: "Workspace created and RBAC initialized",
    ipAddress: "198.51.100.42",
    userAgent: "Chrome / macOS",
    createdAt: new Date(Date.now() - 7200000).toISOString(),
  });

  await store.createSecurityLog({
    id: newId(),
    eventType: "ROLE_CHANGE",
    severity: "WARNING",
    actorId: demoUser.id,
    actorEmail: demoUser.email,
    target: jordan.email,
    details: "Assigned workspace role VIEWER in Korynx Product Lab",
    ipAddress: "203.0.113.19",
    userAgent: "Firefox / Linux",
    createdAt: new Date(Date.now() - 3600000).toISOString(),
  });

  if (customAdmin && customAdmin.email !== DEFAULT_ADMIN_EMAIL) {
    await ensureSeededAccount({
      email: customAdmin.email,
      password: customAdmin.password,
      name: "Workspace Admin",
      platformRole: "ADMIN",
    });
  }

  await seedSuperAdminAccount();
  return demoUser;
}

function stripMongoId<T>(doc: (T & { _id?: unknown }) | null): T | null {
  if (!doc) return null;
  const copy = { ...doc };
  delete copy._id;
  return copy as T;
}

async function col<T extends { id: string }>(name: string): Promise<Collection<T> | null> {
  const db = await getMongo();
  return db ? db.collection<T>(name) : null;
}

export const store = {
  async isMongoActive(): Promise<boolean> {
    return (await getMongo()) !== null;
  },

  // Users
  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.toLowerCase();
    const c = await col<UserRecord>("users");
    if (c) {
      const doc = stripMongoId(await c.findOne({ email: normalized }));
      return doc ? normalizeUser(doc) : null;
    }
    const db = await loadLocalSnapshot();
    const found = db.users.find((u) => u.email === normalized);
    return found ? normalizeUser(found) : null;
  },

  async findUserByLoginIdentifier(identifier: string): Promise<UserRecord | null> {
    const clean = identifier.trim().toLowerCase();
    const byEmail = await store.findUserByEmail(clean);
    if (byEmail) return byEmail;

    if (clean === "admin") {
      const defaultAdmin = await store.findUserByEmail(DEFAULT_ADMIN_EMAIL);
      if (defaultAdmin) return defaultAdmin;
    }
    if (clean === "sam" || clean === "superadmin") {
      const defaultSuper = await store.findUserByEmail(DEFAULT_SUPER_ADMIN_EMAIL);
      if (defaultSuper) return defaultSuper;
    }

    const c = await col<UserRecord>("users");
    if (c) {
      const all = (await c.find({}).toArray()).map((d) => normalizeUser(stripMongoId(d)!));
      return all.find((u) => u.name.toLowerCase() === clean) ?? null;
    }
    const db = await loadLocalSnapshot();
    const found = db.users.find((u) => u.name.toLowerCase() === clean);
    return found ? normalizeUser(found) : null;
  },

  async syncSeededUser(
    userId: string,
    patch: Partial<Pick<UserRecord, "name" | "email" | "passwordHash" | "isDemo" | "platformRole" | "status">>
  ): Promise<UserRecord | null> {
    const c = await col<UserRecord>("users");
    if (c) {
      await c.updateOne({ id: userId }, { $set: patch });
      const doc = stripMongoId(await c.findOne({ id: userId }));
      return doc ? normalizeUser(doc) : null;
    }
    const db = await loadLocalSnapshot();
    const target = db.users.find((u) => u.id === userId);
    if (!target) return null;
    Object.assign(target, patch);
    await persistLocalSnapshot(db);
    return normalizeUser(target);
  },

  async findUserById(id: string): Promise<UserRecord | null> {
    const c = await col<UserRecord>("users");
    if (c) {
      const doc = stripMongoId(await c.findOne({ id }));
      return doc ? normalizeUser(doc) : null;
    }
    const db = await loadLocalSnapshot();
    const found = db.users.find((u) => u.id === id);
    return found ? normalizeUser(found) : null;
  },

  async createUser(user: UserRecord): Promise<UserRecord> {
    const normalized = normalizeUser({ ...user, email: user.email.toLowerCase() });
    const c = await col<UserRecord>("users");
    if (c) {
      await c.insertOne({ ...normalized });
      return normalized;
    }
    const db = await loadLocalSnapshot();
    db.users.push(normalized);
    await persistLocalSnapshot(db);
    return normalized;
  },

  async touchUserLastActive(userId: string): Promise<void> {
    const now = new Date().toISOString();
    const c = await col<UserRecord>("users");
    if (c) {
      await c.updateOne({ id: userId }, { $set: { lastActiveAt: now } });
      return;
    }
    const db = await loadLocalSnapshot();
    const user = db.users.find((u) => u.id === userId);
    if (user) {
      user.lastActiveAt = now;
      await persistLocalSnapshot(db);
    }
  },

  // Workspaces
  async listWorkspacesForUser(userId: string) {
    const mCol = await col<MemberRecord>("members");
    const wCol = await col<WorkspaceRecord>("workspaces");
    const bCol = await col<BoardRecord>("boards");

    let memberships: MemberRecord[];
    let workspaces: WorkspaceRecord[];
    let allMembers: MemberRecord[];
    let boards: BoardRecord[];

    if (mCol && wCol && bCol) {
      memberships = (await mCol.find({ userId }).toArray()).map((d) => stripMongoId(d)!);
      const wsIds = memberships.map((m) => m.workspaceId);
      workspaces = wsIds.length
        ? (await wCol.find({ id: { $in: wsIds } }).toArray()).map((d) => stripMongoId(d)!)
        : [];
      allMembers = wsIds.length
        ? (await mCol.find({ workspaceId: { $in: wsIds } }).toArray()).map((d) => stripMongoId(d)!)
        : [];
      boards = wsIds.length
        ? (await bCol.find({ workspaceId: { $in: wsIds } }).sort({ createdAt: 1 }).toArray()).map(
            (d) => stripMongoId(d)!
          )
        : [];
    } else {
      const db = await loadLocalSnapshot();
      memberships = db.members.filter((m) => m.userId === userId);
      const wsIds = new Set(memberships.map((m) => m.workspaceId));
      workspaces = db.workspaces.filter((w) => wsIds.has(w.id));
      allMembers = db.members.filter((m) => wsIds.has(m.workspaceId));
      boards = db.boards
        .filter((b) => wsIds.has(b.workspaceId))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }

    const roleMap = new Map(memberships.map((m) => [m.workspaceId, m.role]));

    return workspaces.map((w) => {
      const wsBoards = boards.filter((b) => b.workspaceId === w.id);
      return {
        id: w.id,
        name: w.name,
        slug: w.slug,
        description: w.description,
        ownerId: w.ownerId,
        currentUserRole: roleMap.get(w.id) || "VIEWER",
        memberCount: allMembers.filter((m) => m.workspaceId === w.id).length,
        boardCount: wsBoards.length,
        boards: wsBoards.map((b) => ({ id: b.id, title: b.title, description: b.description })),
        createdAt: w.createdAt,
      };
    });
  },

  async findWorkspaceById(id: string): Promise<WorkspaceRecord | null> {
    const c = await col<WorkspaceRecord>("workspaces");
    if (c) return stripMongoId(await c.findOne({ id }));
    const db = await loadLocalSnapshot();
    return db.workspaces.find((w) => w.id === id) ?? null;
  },

  async createWorkspace(ws: WorkspaceRecord): Promise<WorkspaceRecord> {
    const c = await col<WorkspaceRecord>("workspaces");
    if (c) {
      await c.insertOne({ ...ws });
      return ws;
    }
    const db = await loadLocalSnapshot();
    db.workspaces.push(ws);
    await persistLocalSnapshot(db);
    return ws;
  },

  async updateWorkspace(
    id: string,
    patch: Partial<Pick<WorkspaceRecord, "name" | "description" | "updatedAt">>
  ): Promise<WorkspaceRecord | null> {
    const c = await col<WorkspaceRecord>("workspaces");
    if (c) {
      await c.updateOne({ id }, { $set: patch });
      return stripMongoId(await c.findOne({ id }));
    }
    const db = await loadLocalSnapshot();
    const target = db.workspaces.find((w) => w.id === id);
    if (!target) return null;
    Object.assign(target, patch);
    await persistLocalSnapshot(db);
    return target;
  },

  // Members
  async findMember(userId: string, workspaceId: string): Promise<MemberRecord | null> {
    const c = await col<MemberRecord>("members");
    if (c) return stripMongoId(await c.findOne({ userId, workspaceId }));
    const db = await loadLocalSnapshot();
    return db.members.find((m) => m.userId === userId && m.workspaceId === workspaceId) ?? null;
  },

  async findMemberById(memberId: string, workspaceId: string): Promise<MemberRecord | null> {
    const c = await col<MemberRecord>("members");
    if (c) return stripMongoId(await c.findOne({ id: memberId, workspaceId }));
    const db = await loadLocalSnapshot();
    return db.members.find((m) => m.id === memberId && m.workspaceId === workspaceId) ?? null;
  },

  async listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMemberDTO[]> {
    const mCol = await col<MemberRecord>("members");
    const uCol = await col<UserRecord>("users");

    let members: MemberRecord[];
    let users: UserRecord[];

    if (mCol && uCol) {
      members = (await mCol.find({ workspaceId }).sort({ joinedAt: 1 }).toArray()).map(
        (d) => stripMongoId(d)!
      );
      const userIds = members.map((m) => m.userId);
      users = userIds.length
        ? (await uCol.find({ id: { $in: userIds } }).toArray()).map((d) => stripMongoId(d)!)
        : [];
    } else {
      const db = await loadLocalSnapshot();
      members = db.members
        .filter((m) => m.workspaceId === workspaceId)
        .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
      users = db.users;
    }

    const userMap = new Map(users.map((u) => [u.id, u]));
    return members
      .map((m) => {
        const u = userMap.get(m.userId);
        if (!u) return null;
        return {
          id: m.id,
          role: m.role,
          userId: m.userId,
          workspaceId: m.workspaceId,
          joinedAt: m.joinedAt,
          user: toPublicUser(u),
        };
      })
      .filter((x): x is WorkspaceMemberDTO => x !== null);
  },

  async createMember(member: MemberRecord): Promise<MemberRecord> {
    const c = await col<MemberRecord>("members");
    if (c) {
      await c.insertOne({ ...member });
      return member;
    }
    const db = await loadLocalSnapshot();
    db.members.push(member);
    await persistLocalSnapshot(db);
    return member;
  },

  async updateMemberRole(memberId: string, role: Role): Promise<MemberRecord | null> {
    const c = await col<MemberRecord>("members");
    if (c) {
      await c.updateOne({ id: memberId }, { $set: { role } });
      return stripMongoId(await c.findOne({ id: memberId }));
    }
    const db = await loadLocalSnapshot();
    const m = db.members.find((x) => x.id === memberId);
    if (!m) return null;
    m.role = role;
    await persistLocalSnapshot(db);
    return m;
  },

  async deleteMember(memberId: string): Promise<void> {
    const c = await col<MemberRecord>("members");
    if (c) {
      await c.deleteOne({ id: memberId });
      return;
    }
    const db = await loadLocalSnapshot();
    db.members = db.members.filter((m) => m.id !== memberId);
    await persistLocalSnapshot(db);
  },

  async countAdmins(workspaceId: string): Promise<number> {
    const c = await col<MemberRecord>("members");
    if (c) return c.countDocuments({ workspaceId, role: "ADMIN" });
    const db = await loadLocalSnapshot();
    return db.members.filter((m) => m.workspaceId === workspaceId && m.role === "ADMIN").length;
  },

  // Invites
  async listActiveInvites(workspaceId: string): Promise<WorkspaceInviteDTO[]> {
    const now = new Date().toISOString();
    const c = await col<InviteRecord>("invites");
    if (c) {
      return (
        await c
          .find({ workspaceId, acceptedAt: null, expiresAt: { $gt: now } })
          .sort({ createdAt: -1 })
          .toArray()
      ).map((d) => stripMongoId(d)!);
    }
    const db = await loadLocalSnapshot();
    return db.invites
      .filter((i) => i.workspaceId === workspaceId && !i.acceptedAt && i.expiresAt > now)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async findInviteByToken(token: string): Promise<InviteRecord | null> {
    const c = await col<InviteRecord>("invites");
    if (c) return stripMongoId(await c.findOne({ token }));
    const db = await loadLocalSnapshot();
    return db.invites.find((i) => i.token === token) ?? null;
  },

  async createInvite(invite: InviteRecord): Promise<InviteRecord> {
    const c = await col<InviteRecord>("invites");
    if (c) {
      await c.insertOne({ ...invite });
      return invite;
    }
    const db = await loadLocalSnapshot();
    db.invites.push(invite);
    await persistLocalSnapshot(db);
    return invite;
  },

  async markInviteAccepted(id: string): Promise<void> {
    const now = new Date().toISOString();
    const c = await col<InviteRecord>("invites");
    if (c) {
      await c.updateOne({ id }, { $set: { acceptedAt: now } });
      return;
    }
    const db = await loadLocalSnapshot();
    const inv = db.invites.find((i) => i.id === id);
    if (inv) inv.acceptedAt = now;
    await persistLocalSnapshot(db);
  },

  async deleteInvite(id: string, workspaceId: string): Promise<void> {
    const c = await col<InviteRecord>("invites");
    if (c) {
      await c.deleteOne({ id, workspaceId });
      return;
    }
    const db = await loadLocalSnapshot();
    db.invites = db.invites.filter((i) => !(i.id === id && i.workspaceId === workspaceId));
    await persistLocalSnapshot(db);
  },

  // Boards
  async findBoardById(id: string): Promise<BoardRecord | null> {
    const c = await col<BoardRecord>("boards");
    if (c) return stripMongoId(await c.findOne({ id }));
    const db = await loadLocalSnapshot();
    return db.boards.find((b) => b.id === id) ?? null;
  },

  async createBoard(board: BoardRecord): Promise<BoardRecord> {
    const c = await col<BoardRecord>("boards");
    if (c) {
      await c.insertOne({ ...board });
      return board;
    }
    const db = await loadLocalSnapshot();
    db.boards.push(board);
    await persistLocalSnapshot(db);
    return board;
  },

  async nextTaskKey(boardId: string): Promise<string> {
    const c = await col<BoardRecord>("boards");
    if (c) {
      const res = await c.findOneAndUpdate(
        { id: boardId },
        { $inc: { taskSeq: 1 } },
        { returnDocument: "after" }
      );
      const seq = res?.taskSeq ?? Math.floor(Math.random() * 900 + 100);
      return `KRN-${seq}`;
    }
    const db = await loadLocalSnapshot();
    const board = db.boards.find((b) => b.id === boardId);
    if (!board) return `KRN-1`;
    board.taskSeq = (board.taskSeq || 0) + 1;
    await persistLocalSnapshot(db);
    return `KRN-${board.taskSeq}`;
  },

  // Columns
  async listColumns(boardId: string): Promise<ColumnDTO[]> {
    const c = await col<ColumnRecord>("columns");
    if (c) {
      return (await c.find({ boardId }).sort({ position: 1 }).toArray()).map(
        (d) => stripMongoId(d)!
      );
    }
    const db = await loadLocalSnapshot();
    return db.columns
      .filter((colItem) => colItem.boardId === boardId)
      .sort((a, b) => a.position - b.position);
  },

  async findColumnById(id: string): Promise<ColumnRecord | null> {
    const c = await col<ColumnRecord>("columns");
    if (c) return stripMongoId(await c.findOne({ id }));
    const db = await loadLocalSnapshot();
    return db.columns.find((colItem) => colItem.id === id) ?? null;
  },

  async createColumn(column: ColumnRecord): Promise<ColumnRecord> {
    const c = await col<ColumnRecord>("columns");
    if (c) {
      await c.insertOne({ ...column });
      return column;
    }
    const db = await loadLocalSnapshot();
    db.columns.push(column);
    await persistLocalSnapshot(db);
    return column;
  },

  async updateColumn(
    id: string,
    patch: Partial<Pick<ColumnRecord, "title" | "position" | "color" | "updatedAt">>
  ): Promise<ColumnRecord | null> {
    const c = await col<ColumnRecord>("columns");
    if (c) {
      await c.updateOne({ id }, { $set: patch });
      return stripMongoId(await c.findOne({ id }));
    }
    const db = await loadLocalSnapshot();
    const target = db.columns.find((colItem) => colItem.id === id);
    if (!target) return null;
    Object.assign(target, patch);
    await persistLocalSnapshot(db);
    return target;
  },

  async deleteColumn(id: string): Promise<void> {
    const cCol = await col<ColumnRecord>("columns");
    const tCol = await col<TaskRecord>("tasks");
    if (cCol && tCol) {
      await Promise.all([cCol.deleteOne({ id }), tCol.deleteMany({ columnId: id })]);
      return;
    }
    const db = await loadLocalSnapshot();
    db.columns = db.columns.filter((colItem) => colItem.id !== id);
    db.tasks = db.tasks.filter((t) => t.columnId !== id);
    await persistLocalSnapshot(db);
  },

  // Tasks
  async listTasks(boardId: string): Promise<TaskDTO[]> {
    const tCol = await col<TaskRecord>("tasks");
    const uCol = await col<UserRecord>("users");

    let tasks: TaskRecord[];
    let users: UserRecord[];

    if (tCol && uCol) {
      tasks = (await tCol.find({ boardId }).sort({ position: 1 }).toArray()).map(
        (d) => stripMongoId(d)!
      );
      const assigneeIds = Array.from(
        new Set(tasks.map((t) => t.assigneeId).filter((x): x is string => Boolean(x)))
      );
      users = assigneeIds.length
        ? (await uCol.find({ id: { $in: assigneeIds } }).toArray()).map((d) => stripMongoId(d)!)
        : [];
    } else {
      const db = await loadLocalSnapshot();
      tasks = db.tasks
        .filter((t) => t.boardId === boardId)
        .sort((a, b) => a.position - b.position);
      users = db.users;
    }

    const userMap = new Map(users.map((u) => [u.id, toPublicUser(u)]));
    return tasks.map((t) => ({
      ...t,
      assignee: t.assigneeId ? userMap.get(t.assigneeId) ?? null : null,
    }));
  },

  async findTaskById(id: string): Promise<TaskRecord | null> {
    const c = await col<TaskRecord>("tasks");
    if (c) return stripMongoId(await c.findOne({ id }));
    const db = await loadLocalSnapshot();
    return db.tasks.find((t) => t.id === id) ?? null;
  },

  async hydrateTask(task: TaskRecord): Promise<TaskDTO> {
    const assignee = task.assigneeId ? await store.findUserById(task.assigneeId) : null;
    return {
      ...task,
      assignee: assignee ? toPublicUser(assignee) : null,
    };
  },

  async createTask(task: TaskRecord): Promise<TaskRecord> {
    const c = await col<TaskRecord>("tasks");
    if (c) {
      await c.insertOne({ ...task });
      return task;
    }
    const db = await loadLocalSnapshot();
    db.tasks.push(task);
    await persistLocalSnapshot(db);
    return task;
  },

  async updateTask(
    id: string,
    patch: Partial<
      Pick<
        TaskRecord,
        "title" | "description" | "priority" | "labels" | "dueDate" | "columnId" | "position" | "assigneeId" | "updatedAt"
      >
    >
  ): Promise<TaskRecord | null> {
    const c = await col<TaskRecord>("tasks");
    if (c) {
      await c.updateOne({ id }, { $set: patch });
      return stripMongoId(await c.findOne({ id }));
    }
    const db = await loadLocalSnapshot();
    const target = db.tasks.find((t) => t.id === id);
    if (!target) return null;
    Object.assign(target, patch);
    await persistLocalSnapshot(db);
    return target;
  },

  async deleteTask(id: string): Promise<void> {
    const c = await col<TaskRecord>("tasks");
    if (c) {
      await c.deleteOne({ id });
      return;
    }
    const db = await loadLocalSnapshot();
    db.tasks = db.tasks.filter((t) => t.id !== id);
    await persistLocalSnapshot(db);
  },

  // Activities
  async createActivity(activity: ActivityRecord): Promise<ActivityLogDTO> {
    const actor = await store.findUserById(activity.actorId);
    const c = await col<ActivityRecord>("activities");
    if (c) {
      await c.insertOne({ ...activity });
    } else {
      const db = await loadLocalSnapshot();
      db.activities.unshift(activity);
      if (db.activities.length > 500) {
        db.activities = db.activities.slice(0, 500);
      }
      await persistLocalSnapshot(db);
    }
    return {
      ...activity,
      actorName: actor?.name || "Member",
      actorImage: actor?.image ?? null,
    };
  },

  async listActivities(
    workspaceId: string,
    boardId?: string,
    limit = 40
  ): Promise<ActivityLogDTO[]> {
    const aCol = await col<ActivityRecord>("activities");
    const uCol = await col<UserRecord>("users");

    let items: ActivityRecord[];
    let users: UserRecord[];

    if (aCol && uCol) {
      const query: Record<string, string> = { workspaceId };
      if (boardId) query.boardId = boardId;
      items = (await aCol.find(query).sort({ createdAt: -1 }).limit(limit).toArray()).map(
        (d) => stripMongoId(d)!
      );
      const actorIds = Array.from(new Set(items.map((a) => a.actorId)));
      users = actorIds.length
        ? (await uCol.find({ id: { $in: actorIds } }).toArray()).map((d) => stripMongoId(d)!)
        : [];
    } else {
      const db = await loadLocalSnapshot();
      items = db.activities
        .filter((a) => a.workspaceId === workspaceId && (!boardId || a.boardId === boardId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
      users = db.users;
    }

    const userMap = new Map(users.map((u) => [u.id, u]));
    return items.map((a) => {
      const actor = userMap.get(a.actorId);
      return {
        ...a,
        actorName: actor?.name || "Member",
        actorImage: actor?.image ?? null,
      };
    });
  },

  // =========================================================================
  // Super Admin Control Panel Queries & Mutations
  // =========================================================================

  async listAllWorkspacesRaw(): Promise<WorkspaceRecord[]> {
    const c = await col<WorkspaceRecord>("workspaces");
    if (c) return (await c.find({}).toArray()).map((d) => stripMongoId(d)!);
    const db = await loadLocalSnapshot();
    return db.workspaces;
  },

  async getSystemConfig(): Promise<SystemConfigDTO> {
    const c = await col<SystemConfigDTO>("systemConfig");
    if (c) {
      const existing = stripMongoId(await c.findOne({ id: "global" }));
      if (existing) return existing;
      const def = defaultSystemConfig();
      await c.insertOne({ ...def });
      return def;
    }
    const db = await loadLocalSnapshot();
    if (!db.systemConfig) {
      db.systemConfig = defaultSystemConfig();
      await persistLocalSnapshot(db);
    }
    return db.systemConfig;
  },

  async updateSystemConfig(
    patch: Partial<Pick<SystemConfigDTO, "enableNewSignups" | "enableGuestDemo" | "maintenanceMode">>,
    actorEmail: string
  ): Promise<SystemConfigDTO> {
    const current = await store.getSystemConfig();
    const updated: SystemConfigDTO = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
      updatedByEmail: actorEmail,
    };

    const c = await col<SystemConfigDTO>("systemConfig");
    if (c) {
      await c.updateOne({ id: "global" }, { $set: updated }, { upsert: true });
      return updated;
    }
    const db = await loadLocalSnapshot();
    db.systemConfig = updated;
    await persistLocalSnapshot(db);
    return updated;
  },

  async createSecurityLog(log: SecurityAuditLogDTO): Promise<SecurityAuditLogDTO> {
    const c = await col<SecurityAuditLogDTO>("securityLogs");
    if (c) {
      await c.insertOne({ ...log });
      return log;
    }
    const db = await loadLocalSnapshot();
    db.securityLogs.unshift(log);
    if (db.securityLogs.length > 1000) {
      db.securityLogs = db.securityLogs.slice(0, 1000);
    }
    await persistLocalSnapshot(db);
    return log;
  },

  async listSecurityLogs(limit = 200): Promise<SecurityAuditLogDTO[]> {
    const c = await col<SecurityAuditLogDTO>("securityLogs");
    if (c) {
      return (await c.find({}).sort({ createdAt: -1 }).limit(limit).toArray()).map(
        (d) => stripMongoId(d)!
      );
    }
    const db = await loadLocalSnapshot();
    return [...db.securityLogs]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  },

  async getAdminOverview(): Promise<AdminOverviewDTO> {
    const uCol = await col<UserRecord>("users");
    const wCol = await col<WorkspaceRecord>("workspaces");
    const bCol = await col<BoardRecord>("boards");
    const tCol = await col<TaskRecord>("tasks");
    const sCol = await col<SecurityAuditLogDTO>("securityLogs");

    const systemConfig = await store.getSystemConfig();
    const mongoActive = await store.isMongoActive();

    if (uCol && wCol && bCol && tCol && sCol) {
      const users = (await uCol.find({}).toArray()).map((d) => normalizeUser(stripMongoId(d)!));
      const [activeWorkspaces, totalBoards, totalTasks, totalSecurityEvents] = await Promise.all([
        wCol.countDocuments({}),
        bCol.countDocuments({}),
        tCol.countDocuments({}),
        sCol.countDocuments({}),
      ]);
      const suspendedUsers = users.filter((u) => u.status === "SUSPENDED").length;
      return {
        totalUsers: users.length,
        activeUsers: users.length - suspendedUsers,
        suspendedUsers,
        activeWorkspaces,
        totalBoards,
        totalTasks,
        totalSecurityEvents,
        systemConfig,
        storageEngine: mongoActive ? "mongodb" : "local-persistent",
      };
    }

    const db = await loadLocalSnapshot();
    const users = db.users.map(normalizeUser);
    const suspendedUsers = users.filter((u) => u.status === "SUSPENDED").length;
    return {
      totalUsers: users.length,
      activeUsers: users.length - suspendedUsers,
      suspendedUsers,
      activeWorkspaces: db.workspaces.length,
      totalBoards: db.boards.length,
      totalTasks: db.tasks.length,
      totalSecurityEvents: db.securityLogs.length,
      systemConfig,
      storageEngine: "local-persistent",
    };
  },

  async listAllUsersAdmin(): Promise<AdminUserDTO[]> {
    const uCol = await col<UserRecord>("users");
    const mCol = await col<MemberRecord>("members");

    let users: UserRecord[];
    let members: MemberRecord[];

    if (uCol && mCol) {
      users = (await uCol.find({}).sort({ createdAt: -1 }).toArray()).map((d) =>
        normalizeUser(stripMongoId(d)!)
      );
      members = (await mCol.find({}).toArray()).map((d) => stripMongoId(d)!);
    } else {
      const db = await loadLocalSnapshot();
      users = db.users.map(normalizeUser).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      members = db.members;
    }

    return users.map((u) => ({
      ...toPublicUser(u),
      workspaceCount: members.filter((m) => m.userId === u.id).length,
      createdAt: u.createdAt,
    }));
  },

  async countSuperAdmins(): Promise<number> {
    const users = await store.listAllUsersAdmin();
    return users.filter((u) => u.platformRole === "SUPER_ADMIN" && u.status === "ACTIVE").length;
  },

  async updateUserAdmin(
    userId: string,
    patch: Partial<Pick<UserRecord, "platformRole" | "status">>
  ): Promise<UserRecord | null> {
    const c = await col<UserRecord>("users");
    if (c) {
      await c.updateOne({ id: userId }, { $set: patch });
      const doc = stripMongoId(await c.findOne({ id: userId }));
      return doc ? normalizeUser(doc) : null;
    }
    const db = await loadLocalSnapshot();
    const target = db.users.find((u) => u.id === userId);
    if (!target) return null;
    Object.assign(target, patch);
    await persistLocalSnapshot(db);
    return normalizeUser(target);
  },

  async deleteUserAdmin(userId: string): Promise<void> {
    const uCol = await col<UserRecord>("users");
    const mCol = await col<MemberRecord>("members");
    const tCol = await col<TaskRecord>("tasks");
    if (uCol && mCol && tCol) {
      await Promise.all([
        uCol.deleteOne({ id: userId }),
        mCol.deleteMany({ userId }),
        tCol.updateMany({ assigneeId: userId }, { $set: { assigneeId: null } }),
      ]);
      return;
    }
    const db = await loadLocalSnapshot();
    db.users = db.users.filter((u) => u.id !== userId);
    db.members = db.members.filter((m) => m.userId !== userId);
    for (const t of db.tasks) {
      if (t.assigneeId === userId) t.assigneeId = null;
    }
    await persistLocalSnapshot(db);
  },

  async listAllWorkspacesAdmin(): Promise<AdminWorkspaceDTO[]> {
    const wCol = await col<WorkspaceRecord>("workspaces");
    const uCol = await col<UserRecord>("users");
    const mCol = await col<MemberRecord>("members");
    const bCol = await col<BoardRecord>("boards");
    const tCol = await col<TaskRecord>("tasks");

    let workspaces: WorkspaceRecord[];
    let users: UserRecord[];
    let members: MemberRecord[];
    let boards: BoardRecord[];
    let tasks: TaskRecord[];

    if (wCol && uCol && mCol && bCol && tCol) {
      [workspaces, users, members, boards, tasks] = await Promise.all([
        wCol.find({}).sort({ createdAt: -1 }).toArray().then((r) => r.map((d) => stripMongoId(d)!)),
        uCol.find({}).toArray().then((r) => r.map((d) => normalizeUser(stripMongoId(d)!))),
        mCol.find({}).toArray().then((r) => r.map((d) => stripMongoId(d)!)),
        bCol.find({}).toArray().then((r) => r.map((d) => stripMongoId(d)!)),
        tCol.find({}).toArray().then((r) => r.map((d) => stripMongoId(d)!)),
      ]);
    } else {
      const db = await loadLocalSnapshot();
      workspaces = [...db.workspaces].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      users = db.users.map(normalizeUser);
      members = db.members;
      boards = db.boards;
      tasks = db.tasks;
    }

    const userMap = new Map(users.map((u) => [u.id, u]));

    return workspaces.map((w) => {
      const owner = userMap.get(w.ownerId);
      const wsBoards = boards.filter((b) => b.workspaceId === w.id);
      const wsBoardIds = new Set(wsBoards.map((b) => b.id));
      return {
        id: w.id,
        name: w.name,
        slug: w.slug,
        description: w.description,
        ownerName: owner?.name || "Unknown Owner",
        ownerEmail: owner?.email || "unknown",
        memberCount: members.filter((m) => m.workspaceId === w.id).length,
        boardCount: wsBoards.length,
        taskCount: tasks.filter((t) => wsBoardIds.has(t.boardId)).length,
        createdAt: w.createdAt,
      };
    });
  },

  async inspectWorkspaceAdmin(workspaceId: string): Promise<AdminWorkspaceInspectDTO | null> {
    const all = await store.listAllWorkspacesAdmin();
    const summary = all.find((w) => w.id === workspaceId);
    if (!summary) return null;

    const [members, recentActivities, bCol, tCol] = await Promise.all([
      store.listWorkspaceMembers(workspaceId),
      store.listActivities(workspaceId, undefined, 25),
      col<BoardRecord>("boards"),
      col<TaskRecord>("tasks"),
    ]);

    let wsBoards: BoardRecord[];
    let wsTasks: TaskRecord[];

    if (bCol && tCol) {
      wsBoards = (await bCol.find({ workspaceId }).toArray()).map((d) => stripMongoId(d)!);
      const boardIds = wsBoards.map((b) => b.id);
      wsTasks = boardIds.length
        ? (await tCol.find({ boardId: { $in: boardIds } }).toArray()).map((d) => stripMongoId(d)!)
        : [];
    } else {
      const db = await loadLocalSnapshot();
      wsBoards = db.boards.filter((b) => b.workspaceId === workspaceId);
      const boardIds = new Set(wsBoards.map((b) => b.id));
      wsTasks = db.tasks.filter((t) => boardIds.has(t.boardId));
    }

    return {
      workspace: summary,
      boards: wsBoards.map((b) => ({
        id: b.id,
        title: b.title,
        taskCount: wsTasks.filter((t) => t.boardId === b.id).length,
      })),
      members,
      recentActivities,
    };
  },

  async deleteWorkspaceAdmin(workspaceId: string): Promise<void> {
    const wCol = await col<WorkspaceRecord>("workspaces");
    const mCol = await col<MemberRecord>("members");
    const iCol = await col<InviteRecord>("invites");
    const bCol = await col<BoardRecord>("boards");
    const cCol = await col<ColumnRecord>("columns");
    const tCol = await col<TaskRecord>("tasks");
    const aCol = await col<ActivityRecord>("activities");

    if (wCol && mCol && iCol && bCol && cCol && tCol && aCol) {
      const boards = (await bCol.find({ workspaceId }).toArray()).map((d) => stripMongoId(d)!);
      const boardIds = boards.map((b) => b.id);
      await Promise.all([
        wCol.deleteOne({ id: workspaceId }),
        mCol.deleteMany({ workspaceId }),
        iCol.deleteMany({ workspaceId }),
        bCol.deleteMany({ workspaceId }),
        boardIds.length ? cCol.deleteMany({ boardId: { $in: boardIds } }) : Promise.resolve(),
        boardIds.length ? tCol.deleteMany({ boardId: { $in: boardIds } }) : Promise.resolve(),
        aCol.deleteMany({ workspaceId }),
      ]);
      return;
    }

    const db = await loadLocalSnapshot();
    const boardIds = new Set(
      db.boards.filter((b) => b.workspaceId === workspaceId).map((b) => b.id)
    );
    db.workspaces = db.workspaces.filter((w) => w.id !== workspaceId);
    db.members = db.members.filter((m) => m.workspaceId !== workspaceId);
    db.invites = db.invites.filter((i) => i.workspaceId !== workspaceId);
    db.boards = db.boards.filter((b) => b.workspaceId !== workspaceId);
    db.columns = db.columns.filter((c) => !boardIds.has(c.boardId));
    db.tasks = db.tasks.filter((t) => !boardIds.has(t.boardId));
    db.activities = db.activities.filter((a) => a.workspaceId !== workspaceId);
    await persistLocalSnapshot(db);
  },
};
