# Planning Context — AI Agent Workspace MVP

## 1. Discovery
- **Source Spec**: [ai-agent-workspace-spec.md](file:///Users/binhdang/works/AI/aiagent/tools/agent_workspace/ai-agent-workspace-spec.md)
- **Goal**: Build an AI Agent Workspace MVP with a Kanban Control Plane where moving a task to `In Progress` creates an isolated Git worktree and starts an ACP-compatible coding agent session (`Antigravity` CLI first), supporting real-time 2-way chat, activity timeline, terminal streaming, permission approvals, Git diff/status inspection, stop/reconnect, and recovery.
- **Core Design Principles**:
  1. Task and Session are independent entities (1 Task → N Sessions over time).
  2. Each session runs in an isolated Git worktree.
  3. Backend manages CLI lifecycle and ACP protocol; browser never connects directly to CLI or sandbox.
  4. Agent-agnostic internal interface (`CodingAgentClient`), capability-driven (no hardcoded assumptions).
  5. Human-in-the-loop for permissions, stopping active tasks, and moving `Review → Done`.

## 2. Exploration & Environment Verification
- **Workspace State**: Greenfield repository containing only `ai-agent-workspace-spec.md`.
- **Host Tooling Verified**:
  - Java: OpenJDK Temurin `21.0.11` (LTS)
  - Build: Maven (`/opt/homebrew/bin/mvn`); note `mvnd` not installed on host (use `mvn` or install `mvnd` if desired).
  - Node.js: `v26.0.0`, npm `12.2.2`
  - Git: `2.54.0`
  - Docker: `29.9.3`
  - Antigravity CLI: `/Users/binhdang/.local/bin/agy` installed locally with `agy acp --stdio` subcommand (`--process-per-session`, `--sandbox`, `--add-dir`, `--agent`, `--log-file`).
- **Spring Boot 4.0.x Technical Notes**:
  - Latest patch release: `4.0.10` (built on Spring Framework 7.0, Jakarta EE 11, Java 21).
  - **Jackson 3**: Package namespace moved from `com.fasterxml.jackson.*` to `tools.jackson.*` (e.g., `tools.jackson.databind.ObjectMapper`).
  - **Modularized Starters**: Explicit starters required (`spring-boot-starter-webmvc`, `spring-boot-starter-data-mongodb`, `spring-boot-starter-websocket`, `spring-boot-starter-validation`, `spring-boot-starter-actuator`).

## 3. Clarifying Q&A
| # | Question | User Answer | Design Impact |
|---|---|---|---|
| 1 | Implementation scope | **MVP (Phase 1)** end-to-end loop | Focus on single-loop stability; exclude multi-agent orchestration, CI/CD, Jira, K8s. |
| 2 | Database | **MongoDB via Docker Compose** | Use `spring-boot-starter-data-mongodb`; store flexible JSON event payloads natively; use atomic `$inc` counters collection for `TASK-N` keys and per-session `sequence`. |
| 3 | Realtime transport | **Native WebSocket** (Spring WebSocket + JSON envelope) | Expose `/ws/workspaces/{workspaceId}` and `/ws/sessions/{sessionId}` via `TextWebSocketHandler`; include `eventId` and `sequence` for dedup/catch-up. |
| 4 | Frontend stack | **Vite + React 19 + TypeScript + Tailwind CSS + shadcn/ui + `@dnd-kit`** | Fast desktop-first SPA; TanStack Query for REST + Zustand for realtime session state. |
| 5 | ACP / Antigravity CLI deployment | **Separate sandbox Docker Compose** connected via **shared Docker network** | Create `docker-compose.yml` (App) + `sandbox/docker-compose.yml` (Sandbox) joined via external network `agent-workspace-net` and shared volume `/workspaces`. Bridge ACP over internal WebSocket. |
| 6 | Authentication | **Local single-user (no login in MVP)** | Seed default workspace/board on startup; keep `createdBy` field ready for future auth. |

## 4. Architecture Decision

### Chosen Approach: **Pragmatic Approach**
Balanced delivery speed, operational reliability, and clean Phase 2 extensibility.

#### Key Architectural Pillars
1. **Dual Docker Compose Topology**:
   - External network: `agent-workspace-net`
   - Shared named volume: `agent-workspaces` mounted at `/workspaces` in both `backend` and `agent-sandbox` (1:1 identical paths, zero file syncing).
   - **App Stack (`docker-compose.yml`)**: `mongodb` (7.x), `backend` (Spring Boot 4 / Java 21 / `git`), `frontend` (Vite dev / Nginx).
   - **Sandbox Stack (`sandbox/docker-compose.yml`)**: `agent-sandbox` (non-root user, `agy`, `git`, Node.js) with **no** host ports exposed, reachable only from `backend` on `agent-workspace-net`.
2. **Sandbox ACP Bridge (~180 LOC Node.js + `ws`)**:
   - Runs inside `agent-sandbox` on internal port `7070`.
   - `WS /acp/{sessionId}?cwd=/workspaces/...`: spawns `agy acp --stdio` with `detached: true` (own process group), pipes NDJSON JSON-RPC frames between WS and `stdin`/`stdout`, emits tagged `stderr` frames for Terminal panel, emits `exit` frame on process termination, and kills `-pid` (`SIGTERM` → 5s grace → `SIGKILL`).
   - `GET /processes` & `DELETE /processes/{sessionId}`: allows Backend to reconcile orphaned processes on restart and enforce hard-stops.
3. **Backend Modular Monolith (Spec §13)**:
   - Packages under `com.agentworkspace`: `task`, `session`, `agent` (`acp`, `mock`), `workspace` (`git`), `event` (`realtime`), `repository`, `settings`, `common`.
   - Java 21 Virtual Threads (`spring.threads.virtual.enabled=true`) for blocking Git/HTTP/WS client I/O.
   - Dual adapters behind `CodingAgentClient`: `AntigravityAcpAdapter` (production) and `MockAgentAdapter` (dev/CI/E2E without live CLI auth).
   - Backend owns Git worktree operations (`git worktree add/remove`, `git status`, `git diff`, `git log`) directly on `/workspaces`, keeping Diff/Git panels deterministic regardless of agent events.
4. **MongoDB Collections & Indexes**:
   - `repositories`: `_id`, `name`, `cloneUrl`, `localPath`, `defaultBranch`, `credentialRef`
   - `workspace_settings`: `_id` (`default`), `defaultRepositoryId`, `defaultProvider`, `cliArgs`, `workspaceRoot`, `maxConcurrentSessions`, `autoStartOnInProgress`, `secretEnvKeys` (write-only masked)
   - `tasks`: `_id`, `taskKey` (unique), `title`, `description`, `status`, `priority`, `labels`, `order`, `repositoryId`, `activeSessionId`, `createdBy`, `createdAt`, `updatedAt` — index `(status, order)`
   - `agent_sessions`: `_id`, `taskId`, `provider`, `externalSessionId`, `status`, `workspacePath`, `branchName`, `processId`, `capabilities`, `startedAt`, `endedAt`, `lastActivityAt`, `errorCode`, `errorMessage` — index `(taskId, startedAt)`
   - `agent_messages`: `_id`, `sessionId`, `role`, `content`, `deliveryStatus`, `createdAt` — index `(sessionId, createdAt)`
   - `agent_events`: `_id`, `sessionId`, `taskId`, `eventType`, `sequence`, `payload`, `rawPayload`, `occurredAt`, `receivedAt` — unique compound index `(sessionId, sequence)`
   - `counters`: `_id` (`task_key` or `session_seq:{sessionId}`), `seq` (atomic `$inc`)
   - `idempotency_keys`: `_id`, `responseSessionId`, `createdAt` (TTL 24h)
5. **Frontend Architecture**:
   - React 19 + Vite + TypeScript + Tailwind CSS + shadcn/ui + `@dnd-kit`.
   - TanStack Query for REST data/mutations; Zustand for active session realtime stream (`messages`, `activity`, `terminalLines`, `pendingPermissions`, `lastSequence`).
   - Reconnect catch-up: on WS open/reconnect, call `GET /api/sessions/{id}/events?afterSequence={lastSequence}`, deduplicate by `eventId`, and apply in `sequence` order.

### Rejected Alternatives
- **Minimal (`socat` TCP-to-stdio)**: Rejected because `socat` cannot cleanly separate `stderr` for the Terminal panel and provides no `GET /processes` endpoint for backend-restart reconciliation.
- **Clean (Full Sandbox Git+ACP Runner + Strict Hexagonal)**: Deferred because moving Git operations over HTTP adds significant boilerplate for MVP without immediate payoff; the Pragmatic split can evolve to Clean in Phase 2 when moving to multi-host/K8s workers.

## 5. ACP Spike Findings (`agy acp --stdio`)
Verified live via `node scripts/acp-spike.mjs` against `/Users/binhdang/.local/bin/agy` (`Antigravity ACP Server v1.5.32`, NDJSON over JSON-RPC 2.0 stdio):

1. **`initialize`**
   - Request: `{ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": 1, "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false }, "clientInfo": { "name": "...", "version": "..." } } }`
   - Observed response fields:
     - `protocolVersion`: `1`
     - `agentInfo`: `{ "name": "Antigravity ACP Server", "version": "1.5.32" }`
     - `agentCapabilities`:
       - `loadSession`: `true` (both camelCase `loadSession` and snake_case `load_session` returned)
       - `promptCapabilities`: `{ "image": true, "audio": true, "embeddedContext": true }`
       - `sessionCapabilities`: `{ "resume": {}, "close": {}, "load": {}, "list": {}, "additionalDirectories": {}, "fork": {} }`
       - `mcpCapabilities`: `{ "http": true }`
       - `auth`: `{ "logout": {} }`
       - `_meta.antigravity`: `{ "tier": true, "systemPrompt": { "append": true }, "autoReview": true, "turnUsage": true }`
     - `authMethods`: `oauth-personal`, `gemini-api-key`, `agent-platform`
2. **`session/new`**
   - Request: `{ "cwd": "<workspace-path>", "mcpServers": [] }`
   - Observed response fields:
     - `sessionId`: UUID string (store as `externalSessionId` on `AgentSession`)
     - `models`: `{ "currentModelId": "...", "availableModels": [{ "modelId", "name" }] }`
     - `modes`: `{ "currentModeId": "default", "availableModes": ["default", "accept-edits", "auto", "plan"] }`
     - `configOptions`: selectable `model`, `thought_level`, `mode`
     - `_meta.antigravity.tier`: active tier metadata
3. **`session/prompt`**
   - Request: `{ "sessionId": "<uuid>", "prompt": [{ "type": "text", "text": "..." }] }`
   - Observed streaming notifications (all via JSON-RPC notification method `session/update` with shape `{ "sessionId": "...", "update": { "sessionUpdate": "<kind>", ... } }`):
     - `available_commands_update`: `{ availableCommands: [{ name, description }] }`
     - `usage_update`: `{ used, size, _meta?: { antigravity: { turnUsage: { inputTokens, outputTokens, cachedReadTokens, cachedWriteTokens, thoughtTokens, totalTokens } } } }`
     - `session_info_update`: `{ title }`
     - `agent_message_chunk`: `{ content: { type: "text", text: "..." }, messageId: "step-1" }`
   - Final response: `{ "stopReason": "end_turn", "usage": { "inputTokens", "outputTokens", "cachedReadTokens", "cachedWriteTokens", "thoughtTokens", "totalTokens" } }`
4. **Java ACP Adapter Implications (Phase 03)**:
   - Parse `session/update` notifications by inspecting `params.update.sessionUpdate` (and tolerate unknown `sessionUpdate` types gracefully for forward compatibility).
   - Store `agentCapabilities` from `initialize` directly on `AgentSession.capabilities` so UI/Backend stays capability-driven.
   - Support server-initiated requests (e.g., `session/request_permission`) by correlating on JSON-RPC `id` and replying with `{ "outcome": { "outcome": "selected", "optionId": "..." } }` or `{ "outcome": { "outcome": "cancelled" } }`.
