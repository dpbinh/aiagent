# Context: Session Work Status via Antigravity Lifecycle Hooks

## 1. Discovery & Verified Experiment Findings

### Problem
Previously, `agent-duet` only tracked `activityAt` (latest tmux window output or PTY chunk timestamp) and derived `isSessionUnread = activity[id] > lastSeen[id]`. Any new byte on an inactive tab turned the dot blinking amber, making it impossible to distinguish:
- Agent actively streaming output
- Agent paused waiting for user approval / `ask_question` selection
- Agent finished its turn and ready for the next prompt

### Live Experiment Verification
A live `agy` session inside `tmux` with `AGY_WEB_SESSION_ID=exp-sess-42` and a logger hook on all 6 lifecycle events proved:
1. **Environment inheritance**: `AGY_WEB_SESSION_ID` is inherited by every hook (`SessionStart`, `PreInvocation`, `PostInvocation`, `PreToolUse`, `PostToolUse`, `Stop`), even when `agy` attaches to the shared language server.
2. **Hook ordering**:
   - `PreToolUse` fires **before** both `ask_question` selection UI and tool permission prompts.
   - `PostToolUse` fires **after** the user approves/answers and the tool finishes.
   - `Stop` fires at turn termination with `terminationReason` (`"NO_TOOL_CALL"`, `"ERROR"`, `"USER_CANCELED"`) and `fullyIdle: true`.
3. **Startup trust prompt**: Before `SessionStart` fires on an untrusted folder, `agy` displays `"Do you trust the contents of this project?"` with footer `↑/↓ Navigate · enter Confirm`.
4. **Why not ACP**: `agy acp` is a standalone JSON-RPC agent client and cannot attach to or observe an existing TUI session in `tmux`.

---

## 2. Codebase Exploration Findings

### Key Existing Files
- `shared/src/protocol.ts`: Defines `Session`, `EventMsg` (`sessions`, `activity`). Server imports from `@agy-web/shared` MUST remain type-only (enforced by `scripts/check-no-shared-runtime-import.mjs`).
- `server/src/tmux.ts`: `TmuxClient` runs all commands via `run('tmux', [...base, ...])`. `newSession()` already supports per-session `-e KEY=VALUE`. No `capturePane()` wrapper exists yet.
- `server/src/sessions.ts`: `launchSession()` passes `{ AGY_BIN: config.agyBin }` to `tmux.newSession()`. `runReconcile()` and `toSession()` assemble `Session` payloads.
- `server/src/activity.ts`: Runs a 1s `setTimeout`-chained poll loop (`pollOnce()`), maintains `activityCache`, and broadcasts `EventMsg` over `/ws/events`.
- `server/src/config.ts` & `server/src/index.ts`: `DATA_DIR` defaults to `~/.agy-web`. Local dev runs Node directly (no Docker entrypoint); Docker mounts `agent-home:/home/agent`.
- `web/src/useSessions.ts`: Reducer managing `sessions`, `activity`, `lastSeen` (persisted in `localStorage`), and `activeId`.
- `web/src/components/TabBar.tsx` & `web/src/components/DetachedMenu.tsx`: Both duplicate inline status-dot rendering.

---

## 3. Clarifying Questions & Decisions (Phase 3)

| # | Question | User Decision | Design Impact |
|---|----------|---------------|---------------|
| 1 | Dot behavior when viewing/clicking a tab | `done`/`error` clear to `idle` when viewing/selecting tab; `waiting` stays blinking amber until user responds (even on active tab) | Client derives effective state using `lastSeen[id] >= workStateAt` for `done`/`error`, never for `waiting`. |
| 2 | Hook → Server delivery channel | Atomic JSON file in `DATA_DIR/hook-events/<sessionId>.json` | Zero auth/network surface; survives server restart; hook uses `tmp` + `rename`. |
| 3 | Hook installation strategy | Server auto-merges `"agent-duet-status"` into `~/.gemini/config/hooks.json` on startup (both dev and Docker) | Single code path in `hook-installer.ts`; non-destructive merge with backup; script exits immediately if `AGY_WEB_SESSION_ID` is unset. |
| 4 | UI scope & fallback | Sync both `TabBar` and `DetachedMenu` via shared `<StatusDot />`; keep `unread` fallback when session has no hook state | Extract `StatusDot.tsx`; when `workState === undefined`, render existing `unread` amber dot. |

---

## 4. Architecture Decision (Phase 4)

### Chosen Approach: **Clean Architecture** (with Node hook runtime)
Three focused server modules + pure state machine + hybrid `fs.watch` / 1s poll ingestion:
1. **`server/src/work-state.ts`**: 100% pure state machine (`reduceHookEvent`, `detectPromptFromPane`, `parseHookEventRecord`) — zero I/O, trivially unit-testable.
2. **`server/src/hook-installer.ts`**: Idempotent installer writing `DATA_DIR/bin/status-hook.mjs` (invoked with `process.execPath`, zero Python/jq dependencies) and non-destructively merging `"agent-duet-status"` into `~/.gemini/config/hooks.json`.
3. **`server/src/status.ts`**: `WorkStatusService` combining `fs.watch(hookEventsDir)` (debounced sub-50ms transitions) with `reconcile(liveIds, activityMap, startedAtMap)` invoked from `activity.ts`'s 1s poll loop (handles `fs.watch` misses, `tool_pending` >1.5s idle checks, and pre-`SessionStart` trust prompt detection).

### Rejected Alternatives
- **Minimal** (fold into `activity.ts`): Smaller diff, but bloats `activity.ts`, couples hook parsing to tmux polling, and lacks realtime `fs.watch`.
- **Pragmatic** (poll-only 1s): Avoids `fs.watch` complexity, but user explicitly preferred Clean for sub-50ms responsiveness and cleaner module boundaries.
