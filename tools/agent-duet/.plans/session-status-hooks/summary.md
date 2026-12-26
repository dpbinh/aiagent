# Summary: Session Work Status via Antigravity Lifecycle Hooks

## Overview
Implemented accurate per-session work status indicators (`working`, `waiting`, `done`, `error`, `idle`) for `agent-duet` using Antigravity CLI lifecycle hooks, realtime `fs.watch` ingestion with 1s poll reconciliation fallback, and targeted `tmux capture-pane` confirmation. The existing tmux/xterm workflow is unchanged, and non-`agy` shells continue to fall back to the `unread` dot.

## Statistics
- **Phases completed**: 4 / 4
- **Source & test files created**: 8
- **Source & test files modified**: 15
- **Quality review fixes**: 8 issues fixed (1 High, 5 Medium, 2 Low), 2 Low deferred
- **Verification**: `npm test` (lint + 120 server tests + 74 web tests), `npm run typecheck`, `npm run build`, `node scripts/check-no-shared-runtime-import.mjs` — all passed

## Files Changed

### Created
| File | Purpose |
|------|---------|
| `server/src/work-state.ts` | Pure hook payload parser, `reduceHookEvent()` state machine, and `detectPromptFromPane()` |
| `server/src/hook-installer.ts` | Idempotent installer writing `DATA_DIR/bin/status-hook.mjs` and non-destructively merging `"agent-duet-status"` into `~/.gemini/config/hooks.json` |
| `server/src/status.ts` | `WorkStatusService` with `fs.watch` realtime ingestion, 1s `reconcile()` fallback, `capturePane` confirmation, and startup rehydration |
| `web/src/components/StatusDot.tsx` | Shared accessible (`role="img"`) status indicator component with `unread` fallback |
| `server/test/work-state.test.ts` | Unit tests for hook state transitions and pane prompt detection |
| `server/test/hook-installer.test.ts` | Unit tests for hook script execution, safe merge, backup, and path-traversal rejection |
| `server/test/status.test.ts` | Unit tests for `fs.watch`, idle timeout, trust prompt, error resilience, and `clearSession()` |
| `web/test/StatusDot.test.tsx` | Unit tests for all 8 status dot states |

### Modified
| File | Summary of Changes |
|------|--------------------|
| `shared/src/protocol.ts` | Added `WorkState`, `Session.workState` / `workStateAt`, and `status` `EventMsg` |
| `server/src/config.ts` | Added `hookEventsDir`, `hooksJsonPath`, and `disableHookInstall` |
| `server/src/tmux.ts` | Added `capturePane(id, lines = 30)` |
| `server/src/activity.ts` | Invoked `status.reconcile()` in `pollOnce()` and forwarded `clearSession()` |
| `server/src/sessions.ts` | Passed `AGY_WEB_SESSION_ID` / `AGY_WEB_HOOK_DIR` to `tmux.newSession()`, hydrated `workState` in `toSession()`, cleared state on restart/delete |
| `server/src/index.ts` | Wired `WorkStatusService` into `AppContext`, ran `ensureHooksInstalled()` on startup, started/stopped watcher |
| `web/src/useSessions.ts` | Stored `workStates`, handled `status` WS events, cleared `done`/`error` via `lastSeen` on view while keeping `waiting` active, cleared stale state on stop/restart |
| `web/src/index.css` | Added `.animate-working` pulse and `@media (prefers-reduced-motion: reduce)` |
| `web/src/components/TabBar.tsx` | Switched to shared `<StatusDot />` |
| `web/src/components/DetachedMenu.tsx` | Switched to shared `<StatusDot />` and added accessible `sr-only` attention labels |
| `web/src/App.tsx` | Passed `workState` selector to `TabBar` and `DetachedMenu` |
| `server/test/tmux.test.ts` | Added `capturePane()` integration tests |
| `server/test/sessions.test.ts` | Added `workState` hydration & cleanup tests (isolated from user `hooks.json`) |
| `web/test/useSessions.test.ts` | Added `status` event, dismissal, `waiting` persistence, and stop/restart clearing tests |
| `web/test/TabBar.test.tsx` | Added `waiting`, `done`, `error`, `working`, and fallback `unread` tests |
| `web/test/DetachedMenu.test.tsx` | Updated button query for new `sr-only` attention text |

## Key Decisions & Architecture Alignment
- **Clean 3-module server design**: `work-state.ts` (pure), `hook-installer.ts` (setup), `status.ts` (runtime watcher + poll reconciliation).
- **Zero-dependency Node hook**: `status-hook.mjs` runs via `process.execPath`, exits immediately when `AGY_WEB_SESSION_ID` is unset, and writes atomically (`tmp` + `rename`).
- **UX rules**: `waiting` blinks amber on both active and inactive tabs until answered; `done` (blue) and `error` (red) clear to `idle` when the tab is viewed (`lastSeen[id] >= workStateAt`); non-`agy` sessions fall back to `unread`.

## Quality Review Results
- **Fixed**: `capturePane` error resilience, `preStartWaiting` dismissal emitting `idle`, async generation guards against stale resurrection, consolidated dead-session pruning (including `debounceTimers`), random temp filename suffix, client-side stale `workStates` clearing on stop/restart, `StatusDot` lookup refactor with `role="img"`, `DetachedMenu` `sr-only` text, and `prefers-reduced-motion` support.
- **Deferred**: Retained parsed `fullyIdle` / `toolName` / `toolCallId` fields for future tooltip/diagnostics use; retained `getStartedAtMap` helper in `index.ts`.

## Next Steps
- Run `/dev-test .plans/session-status-hooks` for end-to-end verification if desired.
