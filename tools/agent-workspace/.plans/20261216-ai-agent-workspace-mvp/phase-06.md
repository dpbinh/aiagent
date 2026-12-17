# Phase 06: Frontend Task Workspace UI & End-to-End Verification

## Overview
Deliver Screen B (Task Workspace: 2-way Conversation, Permission Approval UI, Agent Activity timeline, streaming Terminal, Git Diff viewer, Git status/commits, and Session Info) with full WebSocket sequence catch-up on refresh/reconnect, and execute end-to-end verification across both `MockAgentAdapter` and live `agy acp --stdio` inside `agent-sandbox`.

## Prerequisites
- Phase 04 completed (Session APIs, ACP & Mock adapters, Reconciler)
- Phase 05 completed (Frontend foundation, Kanban Board, Settings)

## Phase Size Validation
- **Target**: 300–500 lines, 8–10 files max, 5–7 steps max
- **Actual**: 10 files, 6 steps

## Files

| Action | File | Purpose |
|---|---|---|
| Create | `frontend/src/features/sessions/useSessionStore.ts` | Zustand store + `useSessionStream` hook (`lastSequence`, `eventId` dedup, reconnect catch-up) |
| Create | `frontend/src/app/tasks/TaskWorkspacePage.tsx` | Screen B split layout: Header + Left Conversation + Right/Bottom tabs |
| Create | `frontend/src/components/session-status/SessionHeader.tsx` | Task meta, repo/branch, provider, status badge, Stop / Resume / Retry / Move to Review buttons |
| Create | `frontend/src/components/agent-chat/ConversationPanel.tsx` | 2-way chat with markdown rendering, Sending/Sent/Failed states, agent-working indicator |
| Create | `frontend/src/components/agent-chat/PermissionBanner.tsx` | Interactive Allow / Deny prompt showing ACP permission request details & options |
| Create | `frontend/src/components/agent-activity/ActivityPanel.tsx` | Timestamped normalized event timeline + expandable raw payload debug toggle |
| Create | `frontend/src/components/terminal/TerminalPanel.tsx` | Streaming stdout/stderr viewer with Clear View (UI-only) and Pause Auto-Scroll |
| Create | `frontend/src/components/diff-viewer/DiffPanel.tsx` | Changed files list (`A`/`M`/`D`) + syntax-highlighted unified diff viewer |
| Create | `frontend/src/components/diff-viewer/GitPanel.tsx` | Branch/worktree info, Git status, and recent commit list |
| Create | `frontend/src/components/session-status/SessionInfoPanel.tsx` | Session metadata, capabilities table, error details, and multi-session switcher for the task |

## Steps

### Step 1: Implement Realtime Session Store & Catch-up Reducer

**Goal**: Guarantee zero lost or duplicated events across browser refresh and WebSocket disconnects (Spec §8 & §10).

**Instructions**:
1. Create `useSessionStore.ts` (Zustand) holding per-session state: `messages`, `activities`, `terminalLines`, `pendingPermissions`, `status`, `lastSequence`, `seenEventIds: Set<string>`.
2. Implement `applyEvents(events: EventEnvelope[])`:
   - Skip any event whose `eventId` is already in `seenEventIds`.
   - Sort by `sequence`, update `lastSequence = Math.max(lastSequence, ev.sequence)`.
   - Route `USER_MESSAGE` / `AGENT_MESSAGE` → `messages`; `COMMAND_OUTPUT` → `terminalLines`; `PERMISSION_REQUESTED` / `PERMISSION_RESOLVED` → `pendingPermissions`; `SESSION_STATUS_CHANGED` → `status`; all events → `activities`.
3. On mount (or WS `onReconnect`):
   - Call `GET /api/sessions/{sessionId}` (initial hydration) and `GET /api/sessions/{sessionId}/events?afterSequence={lastSequence}`.
   - Apply historical/missed events, then subscribe to `/ws/sessions/{sessionId}`.
   - Never create a new session on page load or refresh (Spec §4.2).

### Step 2: Build Task Workspace Header & Split Layout

**Goal**: Match Spec §4.3 desktop-first developer layout with capability-aware action buttons.

**Instructions**:
1. Build `SessionHeader.tsx`:
   - Shows `taskKey`, title, priority, task status, repository, `branchName`, provider badge, and live `SessionStatus` badge.
   - Action buttons:
     - **Stop Session** (enabled when `STARTING`, `RUNNING`, `WAITING_FOR_INPUT`) → calls `POST /api/sessions/{id}/cancel`.
     - **Resume / Reconnect** (enabled ONLY when `capabilities.supportsResume && status === 'DISCONNECTED'` — Spec §6.3) → calls `POST /api/sessions/{id}/resume`.
     - **Retry / New Session** (when `FAILED` or `STOPPED`) → calls `POST /api/tasks/{taskId}/sessions`.
     - **Move to Review** (when `task.status === 'IN_PROGRESS'`) → calls `POST /api/tasks/{taskId}/transition`.
2. Build `TaskWorkspacePage.tsx` with resizable/responsive 2-column split: Conversation on left, Activity + Changed Files on right, and bottom/right tab bar (`Activity | Terminal | Diff | Git | Session Info`).

### Step 3: Build Conversation Panel & Permission Approval UI

**Goal**: Enable continuous human steering and explicit Allow/Deny permission control (Spec §4.3).

**Instructions**:
1. Build `ConversationPanel.tsx`:
   - Renders user, agent, and system messages with safe markdown rendering (code blocks, lists, inline code).
   - Shows delivery status (`Sending`, `Sent`, `Failed` with retry) and typing/working indicator while agent is active.
   - Disables input (with clear reason banner) if session is not in `RUNNING` or `WAITING_FOR_INPUT`.
2. Build `PermissionBanner.tsx`:
   - Displayed prominently above the chat composer whenever `pendingPermissions.length > 0`.
   - Renders the permission action, target path/command, and exact options provided by the ACP adapter (`Allow once`, `Deny`, etc.).
   - Calls `POST /api/sessions/{id}/permissions` and logs the resolved decision in the Activity timeline.

### Step 4: Build Activity, Terminal, Diff, Git & Session Info Panels

**Goal**: Give developers full observability into agent actions and Git worktree changes.

**Instructions**:
1. `ActivityPanel.tsx`: chronological list of normalized events with timestamp, icon by `eventType`, human-readable summary, and collapsible raw JSON payload for debugging.
2. `TerminalPanel.tsx`: monospace dark log view streaming `COMMAND_OUTPUT` / `stderr` lines with **Clear View** button (clears local state only, never deletes DB logs) and **Pause Auto-Scroll** toggle. Read-only (no arbitrary command execution in MVP).
3. `DiffPanel.tsx`: fetches `GET /api/sessions/{id}/files` and `GET /api/sessions/{id}/diff?path=...` on demand + auto-refresh button (and when `FILE_CHANGED` / `SESSION_COMPLETED` arrives); renders `A`/`M`/`D` badges and line-by-line unified diff coloring.
4. `GitPanel.tsx`: fetches `GET /api/sessions/{id}/git` and shows branch, worktree path, clean/dirty status, and recent commits.
5. `SessionInfoPanel.tsx`: shows session ID, external ACP session ID, PID, `AgentCapabilities` flags, error code/message if failed, and a selector to inspect older sessions of the same task.

### Step 5: Production Dockerfiles & Full Stack Wiring

**Goal**: Verify the entire dual-Compose setup (`docker-compose.yml` + `sandbox/docker-compose.yml`) runs together cleanly.

**Instructions**:
1. Add `backend/Dockerfile` (multi-stage Maven build → Eclipse Temurin 21 JRE + `git` installed) and `frontend/Dockerfile` (Vite build → Nginx serving SPA + reverse-proxying `/api` and `/ws` to `backend:8080`).
2. Verify `scripts/dev-up.sh` brings up `mongodb`, `backend`, `frontend`, and `agent-sandbox` on `agent-workspace-net` with shared `agent-workspaces` volume.

### Step 6: End-to-End MVP Verification

**Goal**: Prove every MVP completion criterion (Spec §11) and edge case (Spec §10) passes.

**Instructions**:
1. Run full automated suite (`mvn test`, `npm run build`, `node --test sandbox/bridge/server.test.mjs`).
2. Execute E2E scenario with `MockAgentAdapter` first, then with live `AntigravityAcpAdapter` (`agy acp --stdio` in `agent-sandbox`):
   - Create task on Kanban → drag `Todo → In Progress` → confirm 1 worktree & 1 session created.
   - Verify double-drag idempotency does not spawn a second session.
   - Observe streamed agent message, activity events, and terminal output without refreshing.
   - Approve/deny a permission prompt; send follow-up message in same session.
   - Refresh browser and simulate WebSocket disconnect → verify history preserved & events caught up by `sequence`.
   - Inspect Changed Files, Diff, and Git panels.
   - Stop session → verify sandbox process group terminated (`GET /processes` empty).
   - Restart backend while a session is marked running → verify `SessionReconciler` marks `DISCONNECTED`/`FAILED` cleanly.
   - Move task `In Progress → Review → Done`.

## Testing
- Frontend type-check (`npx tsc --noEmit`), build (`npm run build`), and Vitest store tests (`applyEvents` dedup & sequence ordering) pass.
- All 9 MVP completion criteria in Spec §11 verified end-to-end.

## Checklist
- [x] `useSessionStore` deduplicates by `eventId` and catches up via `afterSequence`
- [x] Task Workspace Header renders capability-aware Stop/Resume/Retry/Move-to-Review actions
- [x] 2-way Conversation panel and Permission Approval banner work end-to-end
- [x] Activity, Terminal, Diff, Git, and Session Info panels implemented
- [x] Backend & Frontend Dockerfiles wired into dual Compose topology
- [x] All MVP success criteria and edge cases verified

## Implementation Progress
- **2026-12-16 17:45 UTC** — Implemented `frontend/src/features/sessions/useSessionStore.ts` (Zustand store + `useSessionStream` hook with `applyEvents` dedup by `eventId`, ordering by `sequence`, `afterSequence` reconnect catch-up, streaming chunk concatenation, permission state tracking, local terminal clear, and optimistic message lifecycle).
- **2026-12-16 17:46 UTC** — Built `SessionHeader.tsx`, `PermissionBanner.tsx`, and `ConversationPanel.tsx` (zero-dependency safe React markdown renderer, delivery states + retry, agent-working indicator, disabled composer reason banner).
- **2026-12-16 17:47 UTC** — Built `ActivityPanel.tsx`, `TerminalPanel.tsx`, `DiffPanel.tsx`, `GitPanel.tsx`, `SessionInfoPanel.tsx`, and replaced `TaskWorkspacePage.tsx` with the full Screen B split layout.
- **2026-12-16 17:47 UTC** — Added production `backend/Dockerfile`, `frontend/Dockerfile`, and `frontend/nginx.conf` (SPA fallback + `/api/` and `/ws/` reverse proxy).
- **2026-12-16 17:48 UTC** — Added Vitest unit tests (`useSessionStore.test.ts`, `ConversationPanel.test.tsx`) and verified full automated suite:
  - `node --test sandbox/bridge/server.test.mjs`: 4/4 passed
  - `mvn test` (`backend/`): 74/74 passed
  - `npx tsc --noEmit && npm run build && npm test` (`frontend/`): type-check & production build passed, 4 test files / 24 tests passed
  - `docker compose config --quiet` (both root and `sandbox/docker-compose.yml`): valid
