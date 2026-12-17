# Progress Tracking — AI Agent Workspace MVP

## Phase Status

| Phase | Name | Status | Started | Completed | Commit | Notes |
|---|---|---|---|---|---|---|
| 01 | Infrastructure, Docker Topology & Sandbox ACP Bridge | Completed | 2026-12-17 00:08 | 2026-12-17 00:12 | `fc3ada1` | Dual Compose + zero-dep WS-to-stdio Bridge (4/4 tests) + live `agy acp` v1.5.32 spike |
| 02 | Backend Core: Spring Boot 4, MongoDB, Repo & Task API | Completed | 2026-12-17 00:15 | 2026-12-17 00:20 | `7c1b079` | Java 21, SB 4.0.10, Jackson 3, MongoDB, Repo/Settings/Task API (45/45 tests) |
| 03 | Workspace Manager (Git Worktree) & Event/WS Gateway | Completed | 2026-12-17 00:21 | 2026-12-17 00:25 | `74a1b2a` | Git worktree/diff/status + Event store + Native WS (55/55 tests) |
| 04 | ACP Client, Antigravity/Mock Adapters & Session Manager | Completed | 2026-12-17 00:26 | 2026-12-17 00:33 | `147ee0f` | ACP JSON-RPC + Mock adapter + Lifecycle + Reconcile (74/74 tests) |
| 05 | Frontend Foundation, Kanban Board & Settings | Completed | 2026-12-17 00:33 | 2026-12-17 00:40 | `a1120e5` | React 19 + Vite + Tailwind v4 + shadcn/ui + `@dnd-kit` (15/15 tests, tsc & build OK) |
| 06 | Task Workspace UI (Chat/Diff/Terminal/Perms) & E2E | Completed | 2026-12-17 00:43 | 2026-12-17 00:48 | `347d34f` | Screen B Task Workspace + Dockerfiles + full automated suite (102/102 tests) |

## Blockers
- None yet.

## Decision Log
- **2026-12-16**: Selected **Pragmatic** architecture (Spring Boot 4.0.10, Java 21, MongoDB via Docker Compose, Native WebSocket, React 19 Vite + shadcn/ui + `@dnd-kit`, separate Sandbox Docker Compose with lightweight Node.js WS-to-stdio ACP Bridge on shared `agent-workspace-net`).

## Quality Review
- **Reviewed**: 2026-12-17 (3 agents: Simplicity/DRY, Correctness/Security, Conventions)
- **User Decision**: Fix Critical, High, and Medium logic bugs (`C1–C3, H1–H7, M1–M2`); defer `M3–M4` refactors.

| ID | Priority | Summary | Status |
|---|---|---|---|
| C1 | Critical | `PermissionBanner` (`APPROVE`) vs `PermissionResponse.isAllowed()` (`ALLOW`/`APPROVED`) | Fixed |
| C2 | Critical | Docker UID mismatch (`backend` root vs `agent-sandbox` 1000) on `/workspaces` | Fixed |
| C3 | Critical | Symlink path traversal in `GitWorktreeService.buildUntrackedDiff()` | Fixed |
| H1 | High | Git argument injection (`git clone` missing `--`, unvalidated `cloneUrl`/`defaultBranch`, `localPath` escape) | Fixed |
| H2 | High | `SessionReconciler` leaks live sandbox processes & breaks `resumeSession` with 409 | Fixed |
| H3 | High | Missing `externalMessageId` in `MessageResponse` duplicates `AGENT_MESSAGE` on reload | Fixed |
| H4 | High | Bridge crash on `spawn` `'error'` before listener & unguarded `decodeURIComponent` | Fixed |
| H5 | High | Kanban transition contract mismatches (`autoStartOnInProgress`, `IN_PROGRESS->TODO`, `IN_PROGRESS->REVIEW`) | Fixed |
| H6 | High | Java 21 virtual-thread pinning (`synchronized` around I/O) & unbounded `sessionLocks` | Fixed |
| H7 | High | Unhandled ACP server-initiated requests leak map & hang server | Fixed |
| M1 | Medium | `cancelSession` 409 on `DISCONNECTED` sessions | Fixed |
| M2 | Medium | `PERMISSION_RESOLVED` corrupts board card `activeSession.status` | Fixed |
| M3 | Medium | `SessionManager` / `SessionReconciler` / `AntigravityAcpAdapter` DRY refactor | Deferred |
| M4 | Medium | FE `statusMeta` consolidation, mutable `EnumSet`, `HttpClient` `@PreDestroy`, dead `NoOpTaskSessionTrigger` | Deferred |

## Final Notes
- All 6 implementation phases and Stage 2 Quality Review fixes (12/12 selected issues) completed and verified: **125/125** automated tests passing (6 Sandbox Bridge + 92 Backend + 27 Frontend).
