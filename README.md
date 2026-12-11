# KORYNX — Real-Time Collaborative Workspace & Kanban SaaS

KORYNX is a full-stack, multi-tenant project management and real-time Kanban workspace application featuring optimistic drag-and-drop boards, live team presence, workspace role-based access control (RBAC), and a dedicated Super Admin Control Panel (`/admin`) with CISO audit logging.

---

## Core Features

### 1. Multi-Tenant Workspaces & Team Collaboration
- Create and switch between isolated workspaces, each with its own boards, members, and activity history.
- Invite collaborators via email-restricted invitations or shareable workspace invite links (`/invite/:token`) with 7-day expiration.
- **Workspace RBAC**:
  - `ADMIN` — Full workspace governance, member role management, invite creation/revocation, board creation, and workspace settings.
  - `EDITOR` — Create, edit, assign, reorder, and delete Kanban columns and task cards.
  - `VIEWER` — Read-only access to boards, tasks, and activity feeds.

### 2. Real-Time Optimistic Kanban Board
- Create, rename, reorder, and delete Kanban columns (`To Do`, `In Progress`, `In Review`, `Done`, or custom columns).
- Create, edit, assign, prioritize (`LOW`, `MEDIUM`, `HIGH`, `URGENT`), label, and drag-and-drop task cards across columns using `@dnd-kit/core` and `@dnd-kit/sortable`.
- **Optimistic UI Updates** with fractional midpoint positioning and automatic rollback on server errors.
- **Real-Time Synchronization & Presence**:
  - Live online team member presence avatars on every board.
  - Instant board synchronization (`task:created`, `task:updated`, `task:moved`, `task:deleted`, `column:created`, `column:updated`, `column:deleted`) via authenticated WebSockets (`/ws`) and optional **Pusher Channels** (`/api/pusher/auth`).
  - Live activity feed sidebar tracking board actions.

### 3. Super Admin Control Panel (`/admin`)
- Protected by server-side `SUPER_ADMIN` role enforcement (`403 Forbidden` for non-Super Admin accounts) and automatic role-based post-login routing.
- **Master Overview Metrics**: Total registered users (active vs. suspended), active workspaces, total boards & tasks, and live system security status.
- **User Management**: Searchable directory to promote/demote platform roles (`SUPER_ADMIN`, `ADMIN`, `MEMBER`), suspend/unsuspend accounts, or delete users (with self-demotion and last-Super-Admin safeguards).
- **Workspace Oversight**: Inspect any workspace's boards, members, and recent activity or remove workspaces cleanly.
- **Security & Audit Logs (CISO Governance)**: Live security feed capturing logins, role changes, suspensions, deletions, and system switch updates with actor email, IP/device metadata, event filtering, and formula-injection-safe **Export CSV**.
- **Global System Switches**: Live toggles for **Enable New Signups**, **Enable Guest Demo Mode**, and **Maintenance Mode** (displays a system-wide banner and enforces read-only workspace mutations while keeping `/admin` operational).

### 4. Resilient Persistence & Security
- **Database**: Connects to **MongoDB Atlas** when `DATABASE_URL` (or `MONGODB_URI`) is configured, and falls back gracefully to a local persistent atomic JSON store (`.korynx-data/db.json`) if no database is configured or reachable.
- **Authentication & Hardening**: Bcrypt password hashing, HMAC-SHA256 signed `HttpOnly; SameSite=None; Partitioned` session cookies + Bearer tokens, single-use 60s WebSocket tickets, Zod request validation, and CSRF origin checks.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, `@dnd-kit/core`, `@dnd-kit/sortable`, Lucide React
- **Backend**: Node.js 22+, Express, TypeScript (`tsx`), WebSockets (`ws`), Pusher Server/Client (`pusher`, `pusher-js`), Zod, `bcryptjs`
- **Database**: MongoDB (`mongodb`) with automatic local persistent storage fallback

---

## Project Structure

```text
.
├── server.ts                  # Express + Vite middleware / production static server + WebSocket bootstrap
├── index.html                 # App entry point & typography metadata
├── package.json
├── vite.config.ts
├── .env.example               # Environment variable template
└── src/
    ├── App.tsx                # Root router (/ , /admin , /invite/:token) & live board state
    ├── index.css              # Tailwind CSS v4 configuration & dark mode variant
    ├── shared/
    │   └── types.ts           # Shared TypeScript DTOs & realtime event contracts
    ├── lib/
    │   └── api.ts             # Typed API client with in-memory token & CSRF header
    ├── hooks/
    │   └── useRealtimeBoard.ts # WebSocket + optional Pusher Channels realtime hook
    ├── components/
    │   ├── AuthScreen.tsx     # Credential sign-in & account registration UI
    │   ├── Sidebar.tsx        # Workspace switcher, board navigation & /admin link
    │   ├── KanbanBoard.tsx    # Optimistic @dnd-kit Kanban canvas
    │   ├── KanbanColumn.tsx   # Sortable column & quick task creation
    │   ├── TaskCard.tsx       # Draggable task card with priority, labels & assignee
    │   ├── TaskDetailModal.tsx# Full task editor modal
    │   ├── ActivitySidebar.tsx# Real-time workspace/board activity feed
    │   ├── TeamInvitesView.tsx# Member RBAC management & invite links
    │   ├── WorkspaceSettingsView.tsx
    │   ├── InviteAcceptView.tsx
    │   ├── AdminPanel.tsx     # /admin Super Admin & CISO governance console
    │   └── Modals.tsx
    └── server/
        ├── auth.ts            # Signed session tokens, cookie helpers & WS tickets
        ├── store.ts           # MongoDB Atlas + local persistent JSON store & seeding
        ├── permissions.ts     # RBAC, Maintenance Mode, CSRF & request metadata guards
        ├── realtime.ts        # Authenticated WebSocket rooms & Pusher broadcasting
        ├── routes.ts          # Auth, workspaces, invites, boards, columns & tasks APIs
        └── adminRoutes.ts     # /api/admin/* Super Admin & CISO audit routes
```

---

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and set any optional integrations or credential overrides:

```bash
cp .env.example .env
```

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | Optional MongoDB Atlas connection string (uses local persistent store when unset) |
| `AUTH_SECRET` | Secret used to sign session tokens (recommended for production) |
| `PUSHER_APP_ID`, `PUSHER_KEY`, `PUSHER_SECRET`, `PUSHER_CLUSTER` | Optional Pusher Channels server credentials |
| `VITE_PUSHER_KEY`, `VITE_PUSHER_CLUSTER` | Optional Pusher Channels client credentials |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Override seeded Workspace Admin account credentials |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | Override seeded Super Admin account credentials |

### 3. Run Locally
```bash
npm run dev
```
The app and API server run together on **http://localhost:3000**.

### 4. Type Check, Build & Production Start
```bash
npm run lint
npm run build
npm run start
```
