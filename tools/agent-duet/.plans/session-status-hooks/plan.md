# Session Work Status via Antigravity Lifecycle Hooks

## Overview
Replace the ambiguous "unread output" amber dot with accurate agent work states (`working`, `waiting`, `done`, `error`, `idle`) driven by Antigravity CLI lifecycle hooks, `fs.watch` realtime ingestion, and targeted `tmux capture-pane` confirmation. Keep the existing tmux/xterm terminal workflow untouched and preserve `unread` as a fallback for non-`agy` shells.

## Objectives
- [x] Distinguish "waiting for user decision" (blinking amber) from "turn finished" (static blue) and "error" (red).
- [x] Auto-install a non-destructive `"agent-duet-status"` hook in `~/.gemini/config/hooks.json` for both local dev and Docker.
- [x] Deliver sub-50ms status updates via `fs.watch` with 1s poll reconciliation as a safety net.
- [x] Share a single `<StatusDot />` component across `TabBar` and `DetachedMenu`.

## Tech Stack
- TypeScript, Fastify, WebSocket (`/ws/events`), `tmux`
- Node.js zero-dependency hook script (`DATA_DIR/bin/status-hook.mjs`)
- React, Tailwind CSS v4, Vitest, Testing Library

## Phases

| # | Name | Files | Depends | Est |
|---|------|-------|---------|-----|
| 01 | Shared Protocol & Pure Work-State Machine | 3 files | - | S |
| 02 | Hook Installer & Tmux Capture | 5 files | 01 | M |
| 03 | WorkStatusService & Server Wiring | 6 files | 01, 02 | M |
| 04 | Frontend State & Shared StatusDot UI | 8 files | 01, 03 | M |

> Details: `phase-XX.md` | Decisions: `context.md`

## Success Criteria
- [x] `ask_question` immediately triggers blinking amber (`waiting`) on both active and inactive tabs until answered.
- [x] Permission prompts on `run_command` / other tools trigger blinking amber after ~1.5s idle + `capture-pane` confirmation.
- [x] Pre-`SessionStart` folder-trust prompt (`Do you trust the contents of this project?`) triggers blinking amber.
- [x] Normal turn completion (`Stop` with `NO_TOOL_CALL`) shows `done` (blue) on inactive tabs and clears to `idle` when viewed.
- [x] Non-`agy` shells (e.g., plain `bash`) gracefully fall back to the existing `unread` dot.
- [x] All server, web, typecheck, and `check-no-shared-runtime-import` checks pass.

## Risks
| Risk | Impact | Mitigation |
|------|--------|------------|
| `fs.watch` quirks on macOS/Docker bind mounts | M | Debounced per-file reads + 1s `activity.ts` poll reconciliation fallback |
| `agy` TUI changes prompt footer text | M | Isolate regexes in `detectPromptFromPane()` with unit tests; `ask_question` & `Stop` rely purely on hook JSON |
| Corrupting user's `~/.gemini/config/hooks.json` | H | Parse existing JSON, back up before write, merge only `"agent-duet-status"`, atomic rename; fail safely on parse error |
| Hook latency slowing down `agy` loop | M | Hook exits immediately when `AGY_WEB_SESSION_ID` is unset; writes tiny JSON atomically with zero network I/O |

## References
- `context.md` - Architecture decisions, Q&A, exploration findings
- `phase-01.md` to `phase-04.md` - Detailed implementation steps
- `progress.md` - Current status and blockers
