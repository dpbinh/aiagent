# Phase 05: Frontend Foundation, Kanban Board & Workspace Settings

## Overview
Scaffold the React 19 + Vite + TypeScript + Tailwind CSS + shadcn/ui + `@dnd-kit` frontend, build the typed REST API client and reconnecting WebSocket layer, and deliver Screen A (Kanban Board with drag-and-drop & session status badges) and Screen C (Workspace Settings).

## Prerequisites
- Phase 02 & Phase 03 completed (Task/Board, Repository, Settings REST APIs + Native WebSocket endpoints)
- Node.js 22+ & npm available

## Phase Size Validation
- **Target**: 300–500 lines, 8–10 files max, 5–7 steps max
- **Actual**: 10 files (scaffold + services + Kanban + Settings), 5 steps

## Files

| Action | File | Purpose |
|---|---|---|
| Create | `frontend/package.json` | React 19, Vite, TypeScript, Tailwind CSS, shadcn/ui primitives, `@dnd-kit/core`, `@dnd-kit/sortable`, `@tanstack/react-query`, `zustand`, `react-router-dom`, `lucide-react` |
| Create | `frontend/vite.config.ts` | Dev proxy (`/api` and `/ws` → `http://localhost:8080`) and path alias `@/` |
| Create | `frontend/src/types/workspace.ts` | Shared TypeScript types for Board, Task, Session, EventEnvelope, Repository, Settings |
| Create | `frontend/src/services/api/client.ts` | Typed `fetch` wrapper for all Spec §8 REST endpoints + error normalization |
| Create | `frontend/src/services/realtime/wsClient.ts` | Reconnecting Native WebSocket client (exponential backoff, heartbeat, `eventId` dedup) |
| Create | `frontend/src/features/tasks/useBoardStore.ts` | TanStack Query hooks for board/tasks/mutations + workspace WS event listener |
| Create | `frontend/src/app/board/BoardPage.tsx` | Screen A: Header (workspace, repo selector, New Task, WS connection status) + 5-column Kanban |
| Create | `frontend/src/components/kanban/KanbanBoard.tsx` | `@dnd-kit` drag-and-drop board with confirmation dialogs (`Todo → In Progress`, `In Progress → other`) |
| Create | `frontend/src/components/task-card/TaskCard.tsx` | Task ID, title, priority, labels, repo/branch, agent badge, session status, attention indicator |
| Create | `frontend/src/app/settings/SettingsPage.tsx` | Screen C: Repository CRUD, default branch/provider, CLI args, concurrency limit, write-only secrets |

## Steps

### Step 1: Scaffold Vite + React 19 + Tailwind CSS + shadcn/ui

**Goal**: Create a fast, desktop-first developer workspace frontend with clean routing and design tokens.

**Instructions**:
1. Initialize `frontend/` with Vite React-TS template (`react` 19, `typescript`, `tailwindcss`, `shadcn/ui` components: Button, Dialog, Badge, Tabs, Input, Select, ScrollArea, Toast/Sonner).
2. Configure `vite.config.ts` to proxy `/api` → `http://localhost:8080` and `/ws` → `ws://localhost:8080` (`ws: true`).
3. Configure React Router routes in `App.tsx`:
   - `/` → `BoardPage` (default screen per Spec §4.1)
   - `/tasks/:taskId` → `TaskWorkspacePage` (implemented in Phase 06)
   - `/settings` → `SettingsPage`
4. Wrap root in `QueryClientProvider` (TanStack Query) and global toast notifications.

### Step 2: Implement Typed API Client & Reconnecting WebSocket Client

**Goal**: Provide reliable REST + realtime communication with connection status visibility.

**Instructions**:
1. Create `frontend/src/types/workspace.ts` mirroring backend DTOs (`TaskStatus`, `SessionStatus`, `EventType`, `EventEnvelope`, `BoardResponse`, `TaskDto`, `SessionDetailDto`, `RepositoryDto`, `WorkspaceSettingsDto`).
2. Create `frontend/src/services/api/client.ts` covering all REST endpoints, attaching a UUID `idempotencyKey` on `transitionTask` calls.
3. Create `frontend/src/services/realtime/wsClient.ts`:
   - Connects to `/ws/workspaces/{workspaceId}` or `/ws/sessions/{sessionId}`.
   - Exposes reactive connection state (`CONNECTED`, `CONNECTING`, `DISCONNECTED`) for the Header indicator.
   - Sends periodic `{"type":"ping"}` heartbeat and reconnects with exponential backoff (1s → 2s → 4s → max 15s).
   - Triggers an `onReconnect` callback so callers can backfill missed events via `afterSequence`.

### Step 3: Build Screen A — Kanban Board & Task Cards

**Goal**: Deliver a responsive 5-column Kanban board where every card reflects real-time agent/session state (Spec §4.2).

**Instructions**:
1. Build `BoardPage.tsx` header: workspace title, repository filter/selector, `+ New Task` button, Settings link, and live WebSocket connection status pill.
2. Build `TaskCard.tsx` displaying:
   - `taskKey` (`TASK-101`), title, priority badge, labels
   - Repository & branch badge (when present)
   - Agent provider badge (`Antigravity` / `Mock`) + live `SessionStatus` badge (`Starting`, `Running`, `Waiting for Input`, `Completed`, `Failed`, `Stopped`, `Disconnected`)
   - Relative `lastActivityAt` timestamp
   - Pulsing visual indicator when `status === 'WAITING_FOR_INPUT'` (needs user response/permission)
   - Click navigates to `/tasks/:taskId`.
3. Build `CreateEditTaskDialog.tsx` for creating/editing tasks (title, description/requirements, priority, labels, repository).

### Step 4: Implement `@dnd-kit` Drag-and-Drop Rules & Workspace Realtime Sync

**Goal**: Enforce Spec §3.3 & §4.2 drag-and-drop UX rules without optimistic lies.

**Instructions**:
1. Wire `@dnd-kit` across the 5 columns (`BACKLOG`, `TODO`, `IN_PROGRESS`, `REVIEW`, `DONE`).
2. **Drag `Todo → In Progress`**:
   - If `settings.autoStartOnInProgress` is false, show confirmation modal ("Start Antigravity session in a new Git worktree?").
   - Call `POST /api/tasks/{id}/transition` with a fresh `idempotencyKey`; show loading/`Starting` state and only commit column change when backend accepts. On error, revert card and show toast with Retry action.
3. **Drag `In Progress → Todo / Review`**:
   - If active session is `RUNNING` or `WAITING_FOR_INPUT`, open confirmation modal asking whether to **Stop session**, **Keep running**, or **Cancel drag**.
4. **Workspace WebSocket listener**: subscribe to `/ws/workspaces/default`; on `SESSION_STATUS_CHANGED`, `SESSION_STARTED`, `PERMISSION_REQUESTED`, `SESSION_COMPLETED`, `SESSION_FAILED`, invalidate/update the board query cache in place so cards update live without page refresh.

### Step 5: Build Screen C — Workspace Settings Page

**Goal**: Allow configuring repositories, agent defaults, concurrency limits, and write-only secrets (Spec §4.4).

**Instructions**:
1. Build `SettingsPage.tsx` with two clean sections:
   - **Repositories**: list configured repos, Add/Edit/Delete repo (name, localPath / cloneUrl, defaultBranch, credentialRef).
   - **Agent & Workspace Runtime**: default provider (`ANTIGRAVITY` / `MOCK`), CLI executable/args, workspace root, max concurrent sessions, `autoStartOnInProgress` toggle, and write-only Environment Variables / Secrets input (displays only key names with `••••••` placeholder, never displays secret values).

## Testing
- `npm run build` and `npx tsc --noEmit` succeed with zero TypeScript errors.
- Component tests (Vitest + Testing Library) verify `TaskCard` renders all session states & attention badge, and `KanbanBoard` triggers confirmation dialogs on `Todo → In Progress` and `In Progress → Todo`.

## Checklist
- [x] Vite + React 19 + TypeScript + Tailwind + shadcn/ui + `@dnd-kit` configured
- [x] Typed REST client and reconnecting WebSocket client implemented
- [x] 5-column Kanban board renders tasks with live session badges and attention indicators
- [x] Drag-and-drop enforces confirmation dialogs, idempotency keys, and error rollback
- [x] Workspace Settings supports repo CRUD and write-only secrets
- [x] Type-check and component tests pass

## Implementation Progress

- **2026-12-16 17:35 UTC — Step 1 completed**: Scaffolded `frontend/` with Vite 6, React 19, TypeScript 5.8, Tailwind CSS v4, Vitest + Testing Library, and shadcn/ui-style primitives (`Button`, `Badge`, `Dialog`, `Input`, `Textarea`, `Select`, `Tabs`, `ScrollArea`), plus `/api` and `/ws` Vite dev proxy configuration.
- **2026-12-16 17:37 UTC — Step 2 completed**: Implemented `frontend/src/types/workspace.ts` aligned 1:1 with backend REST/WS DTOs, `frontend/src/services/api/client.ts` with error normalization and UUID `idempotencyKey` generation on `transitionTask`, and `frontend/src/services/realtime/wsClient.ts` with exponential backoff, heartbeat pings, `eventId` deduplication, reactive connection state, and `onReconnect` callback.
- **2026-12-16 17:38 UTC — Step 3 completed**: Built `useBoardStore.ts` (TanStack Query hooks + Zustand realtime state + workspace WebSocket cache updater), `TaskCard.tsx` (session status pills, provider badge, repo/branch metadata, pulsing `WAITING_FOR_INPUT` indicator), and `CreateEditTaskDialog.tsx`.
- **2026-12-16 17:39 UTC — Step 4 completed**: Built `KanbanBoard.tsx` (`@dnd-kit` 5-column board with `Todo → In Progress` and `In Progress → other` Stop/Keep/Cancel confirmation modals, non-optimistic commit, and Retry toast on error) and `BoardPage.tsx` (header with repo filter, WS status pill, Settings link, and `+ New Task`).
- **2026-12-16 17:40 UTC — Step 5 & Verification completed**: Built `SettingsPage.tsx` (Repository CRUD + Agent/Runtime defaults + write-only secrets UX), placeholder `TaskWorkspacePage.tsx` for `/tasks/:taskId`, and Vitest component tests (`TaskCard.test.tsx`, `KanbanBoard.test.tsx`). Verified `npx tsc --noEmit`, `npm run build`, and `npm test` (2 test files, 15/15 tests passing).
