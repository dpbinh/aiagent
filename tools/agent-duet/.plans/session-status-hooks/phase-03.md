# Phase 03: WorkStatusService & Server Wiring

## Overview
Implement `WorkStatusService` with `fs.watch` realtime ingestion + 1s poll reconciliation, then wire it into `activity.ts`, `sessions.ts`, and `index.ts`.

## Prerequisites
- Phase 01 and Phase 02 completed.

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `server/src/status.ts` | `WorkStatusService` (`fs.watch` + poll reconciliation + `capturePane` confirmation + rehydration) |
| Modify | `server/src/activity.ts` | Call `status.reconcile()` inside `pollOnce()` and forward `clearSession()` |
| Modify | `server/src/sessions.ts` | Pass `AGY_WEB_SESSION_ID` & `AGY_WEB_HOOK_DIR` in `launchSession()`; hydrate `workState` in `toSession()`; clear on restart/delete |
| Modify | `server/src/index.ts` | Call `ensureHooksInstalled()`, create & wire `WorkStatusService` into `AppContext`, start/stop lifecycle |
| Create | `server/test/status.test.ts` | Deterministic unit tests for `WorkStatusService` (watch, poll, idle timeout, trust prompt, rehydration) |
| Modify | `server/test/sessions.test.ts` | Verify env injection, `workState` hydration in `GET /api/sessions`, and cleanup on restart/delete |

## Steps

### Step 1: Implement `server/src/status.ts`
**Goal**: Manage per-session `InternalWorkState`, react to hook files in <50ms via `fs.watch`, and reconcile idle/trust prompts via 1s poll.
**Instructions**:
1. Define `WorkStatusService` interface:
   - `get(sessionId: string): { workState: WorkState; at: number } | undefined`
   - `clearSession(sessionId: string): Promise<void>` (deletes in-memory state + unlinks `<sessionId>.json` if present)
   - `reconcile(liveIds: Set<string>, activityMap: Map<string, number>, startedAtMap?: Map<string, number>): Promise<void>`
   - `start(): void`
   - `stop(): void`
2. Inject dependencies into `createWorkStatusService(deps)`:
   - `{ eventsDir, capturePane, onChange, now?, toolPendingIdleMs? }` (`now` defaults to `Date.now`, `toolPendingIdleMs` defaults to `1500`).
3. **Realtime `fs.watch`**:
   - In `start()`, ensure `eventsDir` exists and attach `fs.watch(eventsDir, (_, filename) => ...)`.
   - Ignore non-`.json` / `.tmp` filenames; extract `sessionId = filename.slice(0, -5)` and validate with `isValidSessionId()`.
   - Debounce per-session reads by `30ms` (using `setTimeout` + `.unref()`), then read & parse `<sessionId>.json` via `parseHookEventRecord()`.
   - Wrap `fs.watch` in try/catch (if unsupported or watcher errors, log once and rely seamlessly on `reconcile()`).
4. **State update & emission (`applyRecord`)**:
   - Ignore records with `record.at < sessionStartedAt` (prevents stale pre-restart files from tainting a restarted session).
   - Run `reduceHookEvent(prev, record)` and compare `toPublicWorkState(next)` with previous emitted `{ workState, at }`.
   - Call `onChange(sessionId, workState, at)` only when `workState` changes (or transitions to a newer `done`/`error`/`waiting` timestamp).
5. **1s Reconciliation (`reconcile(liveIds, activityMap, startedAtMap)`)**:
   - Prune in-memory state and orphan `.json` files for sessions not in `liveIds`.
   - For each live session:
     - Read `<sessionId>.json` if its `mtimeMs` is newer than last-read `mtimeMs` (safety net for missed `fs.watch` events AND startup rehydration after server restart).
     - **Case A (`tool_pending`)**: if `now() - Math.max(internal.at, activityMap.get(id) ?? 0) >= toolPendingIdleMs`, call `capturePane(id, 30)`. If `detectPromptFromPane(pane)` is `true`, transition to `{ state: 'waiting', at: now() }` and emit.
     - **Case B (no hook file yet)**: if `internal === undefined` and `now() - (activityMap.get(id) ?? 0) >= toolPendingIdleMs` (or session just started and pane is idle), call `capturePane(id, 30)`. If `detectPromptFromPane(pane)` is `true` (e.g., folder-trust prompt), transition to `{ state: 'waiting', at: now() }`. If it was previously `waiting` from pre-`SessionStart` and `detectPromptFromPane(pane)` becomes `false`, clear back to `undefined`.
     - Throttle `capturePane` calls per session (at most once per 1s, skipped if already `waiting` and still has no new activity).
6. In `stop()`, close `fs.watch` handle and clear all pending debounce timers.

### Step 2: Wire into `activity.ts`, `sessions.ts`, and `index.ts`
**Goal**: Connect `WorkStatusService` to session creation, reconciliation, WebSocket broadcast, and clean shutdown.
**Instructions**:
1. **`server/src/activity.ts`**:
   - Accept optional `status?: WorkStatusService` and `getStartedAtMap?: () => Map<string, number>` in `createActivityService(deps)`.
   - Inside `pollOnce()`, after building `currentLiveIds` and updating `activityCache`, call `await status?.reconcile(currentLiveIds, activityCache, getStartedAtMap?.())`.
   - In `clearSession(id)`, also trigger `void status?.clearSession(id)`.
2. **`server/src/sessions.ts`**:
   - Accept optional `status?: WorkStatusService` in `createSessionsService(deps)`.
   - In `launchSession()`:
     - Clear any prior hook event file (`await status?.clearSession(opts.id)`) before launching.
     - Pass `{ AGY_BIN: config.agyBin, AGY_WEB_SESSION_ID: opts.id, AGY_WEB_HOOK_DIR: config.hookEventsDir }` to `tmux.newSession()`.
   - In `toSession(meta, isLive, activityAt, workStatus)`: attach `workState` and `workStateAt` when `isLive && workStatus !== undefined`.
   - In `DELETE /api/sessions/:id` and `POST /api/sessions/:id/restart`, call `await status?.clearSession(id)`.
3. **`server/src/index.ts`**:
   - In `buildApp()`:
     - Create `status = deps.status ?? createWorkStatusService({ eventsDir: config.hookEventsDir, capturePane: (id, lines) => tmux.capturePane(id, lines), onChange: (sessionId, workState, at) => activity.broadcast({ type: 'status', sessionId, workState, at }) })`.
     - Pass `status` into `createActivityService`, `createSessionsService`, and `app.decorate('ctx', { ..., status })`.
     - In `onClose` hook, call `status.stop()`.
   - In `main()`:
     - If `!config.disableHookInstall`, call `await ensureHooksInstalled({ dataDir: config.dataDir, hooksJsonPath: config.hooksJsonPath })` (log warning on error; do not crash server startup).
     - Call `app.ctx.status.start()` right alongside `app.ctx.activity.start()`.

### Step 3: Write Unit & Integration Tests
**Goal**: Verify realtime watch, poll fallback, idle confirmation, restart cleanup, and WS broadcast.
**Instructions**:
1. Create `server/test/status.test.ts` (using temp dir + injected `capturePane` + controllable `now`):
   - Writing `sess1.json` triggers `onChange` via `fs.watch` within 200ms.
   - `PreToolUse(ask_question)` emits `waiting` immediately without calling `capturePane`.
   - `PreToolUse(run_command)` emits `working`; after advancing `now` past 1500ms idle, `reconcile()` calls `capturePane`: emits `waiting` when prompt detected, stays `working` when command is still running.
   - Pre-`SessionStart` folder-trust prompt emits `waiting`, and clears once dismissed.
   - `reconcile()` rehydrates existing files on startup, prunes dead sessions, and ignores timestamps older than `startedAt`.
2. Update `server/test/sessions.test.ts`:
   - Pass `disableHookInstall: true` in test config (never touch real `~/.gemini/config/hooks.json`).
   - Verify `GET /api/sessions` includes `workState` / `workStateAt` when hook status is present, and `DELETE` / `restart` clears the hook file.

## Testing
- Run `npm test --workspace=server`
- Run `npm run typecheck` and `node scripts/check-no-shared-runtime-import.mjs`

## Checklist
- [x] `server/src/status.ts` implemented with `fs.watch` + `reconcile()`
- [x] `activity.ts`, `sessions.ts`, `index.ts` wired cleanly
- [x] `server/test/status.test.ts` and full server test suite pass
- [x] Typecheck and shared-import check pass

## Implementation Progress
- **Step 1** (2026-12-26T16:38Z): Created `server/src/status.ts` implementing `WorkStatusService` with `fs.watch` (30ms per-session debounce, graceful fallback on watcher errors), `reconcile()` (mtime-based safety net & rehydration, dead-session pruning, orphan `.json` cleanup, `tool_pending` idle confirmation after 1500ms, pre-`SessionStart` prompt detection/clearing, 1s `capturePane` throttle), and `clearSession()`.
- **Step 2** (2026-12-26T16:38Z): Wired `WorkStatusService` into `server/src/activity.ts` (`reconcile` in `pollOnce`, `clearSession`), `server/src/sessions.ts` (`AGY_WEB_SESSION_ID` & `AGY_WEB_HOOK_DIR` env injection, `workState`/`workStateAt` hydration in `toSession`, cleanup on launch/restart/delete), and `server/src/index.ts` (`ensureHooksInstalled` on startup unless disabled, `status` in `AppContext`, `start()`/`stop()` lifecycle, WS `status` broadcast).
- **Step 3** (2026-12-26T16:39Z): Created `server/test/status.test.ts` (5 unit tests) and updated `server/test/sessions.test.ts` (`AGY_DISABLE_HOOK_INSTALL=1` + workState hydration/cleanup integration test). Fixed `waitFor` options signature in `server/test/status.test.ts`.
- **Files created**: `server/src/status.ts`, `server/test/status.test.ts`
- **Files modified**: `server/src/activity.ts`, `server/src/sessions.ts`, `server/src/index.ts`, `server/test/sessions.test.ts`
- **Decisions**:
  - Added optional `getStartedAt?: (sessionId: string) => number | undefined` to `WorkStatusServiceDeps` so the `fs.watch` path also rejects stale pre-restart records.
  - When a pre-`SessionStart` synthetic `waiting` state is cleared because `detectPromptFromPane(pane)` becomes `false`, in-memory state is deleted back to `undefined` without emitting a synthetic `'idle'` event.
  - When a real hook event arrives while a session is in pre-`SessionStart` synthetic `waiting`, `reduceHookEvent` runs with `prev = undefined` so the real hook event always wins.
- **Verification**:
  - `npm test --workspace=server` (15 files, 116 tests passed; `test/status.test.ts` re-run after `waitFor` fix: 5/5 passed)
  - `npm run typecheck` (passed)
  - `node scripts/check-no-shared-runtime-import.mjs` (passed)
