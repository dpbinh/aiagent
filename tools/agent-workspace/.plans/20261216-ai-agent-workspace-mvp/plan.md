# AI Agent Workspace MVP

## Overview
Build a desktop-first **AI Agent Workspace** where a Kanban board acts as a Control Plane for ACP-compatible coding agent sessions. Moving a task to `In Progress` provisions an isolated Git worktree and launches an `agy acp --stdio` session inside a separate sandbox Docker Compose container over a shared Docker network, streaming real-time chat, activity, terminal logs, permission prompts, and Git diffs to a React 19 UI.

## Objectives
- [x] Stand up dual Docker Compose stacks (App + Sandbox) on shared network `agent-workspace-net` with shared `/workspaces` volume and Sandbox ACP Bridge
- [x] Implement Spring Boot 4.0.x (Java 21, MongoDB, Native WebSocket) backend with modular monolith structure
- [x] Build capability-driven `AntigravityAcpAdapter` + `MockAgentAdapter` behind `CodingAgentClient`
- [x] Deliver React 19 + Vite + TypeScript + Tailwind + shadcn/ui + `@dnd-kit` Kanban Board, Task Workspace, and Settings UI
- [x] Verify end-to-end MVP loop, error handling, reconnect catch-up, and backend-restart reconciliation

## Tech Stack
- **Backend**: Java 21 (Virtual Threads), Spring Boot 4.0.10, Jackson 3 (`tools.jackson.*`), Spring Data MongoDB, Native Spring WebSocket, Maven
- **Database**: MongoDB 7.x (Docker Compose)
- **Sandbox Runtime**: Separate Docker Compose (`agent-sandbox`), Antigravity CLI (`agy acp --stdio`), Node.js WS-to-stdio ACP Bridge
- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS, shadcn/ui, `@dnd-kit`, TanStack Query, Zustand

## Phases

| # | Name | Files | Depends | Est |
|---|------|-------|---------|-----|
| 01 | Infrastructure, Docker Topology & Sandbox ACP Bridge | 9 files | - | M |
| 02 | Backend Core: Spring Boot 4, MongoDB, Repo & Task API | 10 files | 01 | M |
| 03 | Workspace Manager (Git Worktree) & Event/WS Gateway | 9 files | 02 | M |
| 04 | ACP Client, Antigravity/Mock Adapters & Session Manager | 10 files | 01, 03 | L |
| 05 | Frontend Foundation, Kanban Board & Settings | 10 files | 02, 03 | M |
| 06 | Task Workspace UI (Chat/Diff/Terminal/Perms) & E2E | 10 files | 04, 05 | L |

> Details: `phase-01.md`–`phase-06.md` | Decisions: `context.md`

## Success Criteria
- [x] Create task on Kanban and drag `Todo → In Progress` creates exactly one worktree and one session (idempotent)
- [x] Agent receives task context and streams messages/activity/terminal output to UI without refresh
- [x] User sends follow-up messages and approves/denies permission requests in the same session
- [x] Browser refresh and WebSocket disconnect preserve history and catch up via `sequence` without spawning duplicate sessions
- [x] User can stop session, inspect Git status/diff/changed files, and move task `Review → Done`
- [x] CLI/ACP startup errors, process crashes, and backend restarts are surfaced cleanly and reconciled

## Risks
| Risk | Impact | Mitigation |
|------|--------|------------|
| `agy acp --stdio` exact JSON-RPC payloads/capabilities differ from generic ACP assumptions | H | Run Phase 01 live CLI spike first; log raw payloads; keep adapter capability-driven |
| Spring Boot 4 Jackson 3 (`tools.jackson.*`) incompatibilities | M | Pin Spring Boot 4.0.10 starters explicitly; use `tools.jackson.databind.ObjectMapper` |
| Git worktree lock contention or accidental dirty-worktree deletion | M | Synchronize per-repo worktree ops; never auto-delete worktrees with uncommitted changes |
| Process tree orphans inside sandbox container | M | Spawn `agy` in its own process group (`detached: true`), kill `-pid` (`SIGTERM → SIGKILL`), reconcile via `GET /processes` |

## References
- `context.md` - Architecture decisions, Q&A, exploration findings
- `phase-01.md` to `phase-06.md` - Detailed implementation steps
- `progress.md` - Current status and blockers
