# Phase 04: ACP Client, Antigravity/Mock Adapters & Session Manager

## Overview
Implement the agent-agnostic `CodingAgentClient` interface, the real `AntigravityAcpAdapter` (communicating with `agent-sandbox` over the Phase 01 WS-to-stdio Bridge via JSON-RPC 2.0), the `MockAgentAdapter` for offline dev/testing, and the `SessionManager` that orchestrates worktrees, session lifecycle, 2-way messaging, permission approvals, cancellation, resume, and backend-restart reconciliation.

## Prerequisites
- Phase 01 completed (`agent-sandbox` Bridge + `agy acp --stdio` spike findings in `context.md`)
- Phase 02 & Phase 03 completed (Task API, `GitWorktreeService`, `EventService`, `RealtimeGateway`)

## Phase Size Validation
- **Target**: 300–500 lines, 8–10 files max, 5–7 steps max
- **Actual**: 10 files, 6 steps

## Files

| Action | File | Purpose |
|---|---|---|
| Create | `backend/src/main/java/com/agentworkspace/agent/domain/CodingAgentClient.java` | Internal interface (Spec §6.2) + `AgentCapabilities`, `AgentSessionConfig`, `AgentSessionHandle`, `PermissionResponse` |
| Create | `backend/src/main/java/com/agentworkspace/agent/domain/AgentEventListener.java` | Callback interface (`onEvent`, `onPermissionRequest`, `onTerminalOutput`, `onProcessExit`, `onError`) |
| Create | `backend/src/main/java/com/agentworkspace/agent/acp/SandboxWsTransport.java` | Java 21 `java.net.http.WebSocket` transport to `ws://agent-sandbox:7070/acp/{sessionId}` |
| Create | `backend/src/main/java/com/agentworkspace/agent/acp/AcpJsonRpcClient.java` | JSON-RPC 2.0 request/response correlation (`CompletableFuture`), notifications, server-initiated requests (permissions) |
| Create | `backend/src/main/java/com/agentworkspace/agent/acp/AntigravityAcpAdapter.java` | `CodingAgentClient` implementation: `initialize` capability discovery, `session/new`, `session/prompt`, `session/cancel`, `session/load`, event normalization |
| Create | `backend/src/main/java/com/agentworkspace/agent/mock/MockAgentAdapter.java` | Deterministic mock adapter simulating streaming replies, tool activity, terminal logs, and permission prompts |
| Create | `backend/src/main/java/com/agentworkspace/session/domain/SessionDocuments.java` | `AgentSessionDocument`, `SessionStatus` state machine, `AgentMessageDocument`, `DeliveryStatus`, `PermissionRecord` |
| Create | `backend/src/main/java/com/agentworkspace/session/application/SessionManager.java` | Orchestrates worktree + adapter start/send/cancel/resume/permission + `TaskSessionTrigger` impl |
| Create | `backend/src/main/java/com/agentworkspace/session/application/SessionReconciler.java` | Startup `@EventListener(ApplicationReadyEvent.class)` reconciler querying Sandbox `GET /processes` |
| Create | `backend/src/main/java/com/agentworkspace/session/api/SessionController.java` | Full Session REST APIs (Spec §8 + `/permissions`, `/git`) |

## Steps

### Step 1: Define `CodingAgentClient` & Capability Models

**Goal**: Decouple all business logic from ACP protocol specifics (Spec §6.2 & §6.3).

**Instructions**:
1. Implement `CodingAgentClient` exactly matching Spec §6.2: `getCapabilities()`, `startSession(...)`, `sendMessage(...)`, `cancel(...)`, `resumeSession(...)`, `respondToPermission(...)`, `close(...)`.
2. Define `AgentCapabilities(boolean supportsResume, boolean supportsFork, boolean supportsCancel, boolean supportsStreaming, boolean supportsPermissions)` — populated dynamically from ACP `initialize` response, never hardcoded.
3. Implement `AgentRegistry` (Spring bean map keyed by provider name: `ANTIGRAVITY`, `MOCK`) so switching providers is a config/setting choice.

### Step 2: Implement `SandboxWsTransport` & `AcpJsonRpcClient`

**Goal**: Establish reliable JSON-RPC 2.0 over the Sandbox Bridge WebSocket using Java 21 standard HTTP/WebSocket client and Jackson 3.

**Instructions**:
1. `SandboxWsTransport` connects to `${app.sandbox.ws-url}/acp/{sessionId}?cwd={encodedWorktreePath}` using `java.net.http.HttpClient`.
2. Parse incoming Bridge envelopes (`started`, `stdout`, `stderr`, `exit`, `error`):
   - `started` → record `pid`.
   - `stdout` → forward JSON-RPC line to `AcpJsonRpcClient`.
   - `stderr` → forward to `AgentEventListener.onTerminalOutput(line)`.
   - `exit` → complete pending RPC futures exceptionally and invoke `onProcessExit(code, signal)`.
3. `AcpJsonRpcClient` manages:
   - Monotonic JSON-RPC `id` (`AtomicLong`), `ConcurrentHashMap<Long, CompletableFuture<JsonNode>> pendingRequests` with configurable startup/request timeouts.
   - Outbound `sendRequest(method, params)` and `sendNotification(method, params)`.
   - Inbound server-initiated requests (e.g., `session/request_permission`): store pending `requestId`, notify listener, and send JSON-RPC response when `respondToPermission(...)` is called.

### Step 3: Implement `AntigravityAcpAdapter` & `MockAgentAdapter`

**Goal**: Normalize Antigravity ACP notifications into internal `EventType` envelopes and provide a full-fidelity mock for automated tests.

**Instructions**:
1. In `AntigravityAcpAdapter.startSession(...)`:
   - Open `SandboxWsTransport` in the prepared worktree `cwd`.
   - Send ACP `initialize` handshake (align exact payload with Phase 01 spike findings in `context.md`).
   - Extract `AgentCapabilities` from the response.
   - Send `session/new` (with `cwd` and MCP/settings if supported) → capture `externalSessionId`.
   - Send initial `session/prompt` containing formatted Task Context (`taskKey`, `title`, `description`, `branchName`).
   - Map incoming ACP `session/update` notifications to internal events (`AGENT_MESSAGE`, `TOOL_ACTIVITY`, `AGENT_THOUGHT_OR_PROGRESS`, `FILE_CHANGED`, `COMMAND_OUTPUT`) while always preserving `rawPayload`.
2. Handle `resumeSession`: check `capabilities.supportsResume()`; if false, throw `UnsupportedOperationException("Agent does not support resume")` (never fake resume — Spec §6.3).
3. Implement `MockAgentAdapter` that emits realistic streamed chunks, tool activity, a permission request (triggered when prompt contains `"permission"` or on first run), and clean completion/cancellation so FE & E2E tests work deterministically offline.

### Step 4: Implement `SessionStateMachine` & `SessionManager`

**Goal**: Manage the full session lifecycle with strict state transitions, concurrency checks, and idempotency.

**Instructions**:
1. Enforce `SessionStatus` transitions from Spec §6.4:
   `CREATED → STARTING → RUNNING ↔ WAITING_FOR_INPUT → (COMPLETED | FAILED | STOPPING → STOPPED | DISCONNECTED)`.
2. Wire `SessionManager` as the `TaskSessionTrigger` bean so moving `Todo → In Progress` calls `startSessionForTask(taskId)`:
   - Check `maxConcurrentSessions` setting.
   - Create `AgentSessionDocument` (`CREATED` → `STARTING`) and link `task.activeSessionId`.
   - Call `GitWorktreeService.createWorktree(...)`; if it fails, mark session `FAILED`, emit `SESSION_FAILED`, and abort without calling agent.
   - Start agent via `CodingAgentClient.startSession(...)` asynchronously on a virtual thread; on success transition to `RUNNING` and emit `SESSION_STARTED`.
3. `sendMessage(sessionId, content)`:
   - Validate session is in `RUNNING` or `WAITING_FOR_INPUT` (reject clearly with `409` if `STARTING`, `STOPPED`, `FAILED`, or `DISCONNECTED`).
   - Save `AgentMessageDocument` (`USER`, `PENDING`), forward to adapter, update to `SENT` (or `FAILED` on error), and emit `USER_MESSAGE`.
4. `resolvePermission(sessionId, requestId, decision)`:
   - Forward to `adapter.respondToPermission(...)`, record decision + timestamp, emit `PERMISSION_RESOLVED`, transition `WAITING_FOR_INPUT → RUNNING`.
5. `cancelSession(sessionId)`:
   - Transition to `STOPPING`, call `adapter.cancel(...)` + `adapter.close(...)`, fallback to Sandbox `DELETE /processes/{sessionId}`, transition to `STOPPED`.

### Step 5: Implement `SessionReconciler` & `SessionController`

**Goal**: Reconcile sessions safely on backend restart (Spec §9.1 & §10) and expose all Session REST endpoints (Spec §8).

**Instructions**:
1. `SessionReconciler` runs on `ApplicationReadyEvent`:
   - Query MongoDB for sessions in `STARTING`, `RUNNING`, `WAITING_FOR_INPUT`, `STOPPING`.
   - Query Sandbox `GET /processes`.
   - For sessions whose process is gone, mark `DISCONNECTED` (if `capabilities.supportsResume`) or `FAILED` (if not), emit `SESSION_DISCONNECTED`/`SESSION_FAILED`, and **never** auto-spawn a new session.
2. `SessionController` exposes:
   - `GET /api/tasks/{taskId}/sessions`
   - `POST /api/tasks/{taskId}/sessions` (retry / create new session)
   - `GET /api/sessions/{sessionId}` (detail + capabilities + messages + pending permissions)
   - `POST /api/sessions/{sessionId}/messages`
   - `POST /api/sessions/{sessionId}/permissions`
   - `POST /api/sessions/{sessionId}/cancel`
   - `POST /api/sessions/{sessionId}/resume`
   - `GET /api/sessions/{sessionId}/events?afterSequence=0`
   - `GET /api/sessions/{sessionId}/files`
   - `GET /api/sessions/{sessionId}/diff?path=...`
   - `GET /api/sessions/{sessionId}/git`

### Step 6: Unit & Integration Tests

**Goal**: Verify ACP JSON-RPC framing, state machine rules, Mock adapter lifecycle, and startup reconciliation.

**Instructions**:
1. Test `AcpJsonRpcClient` request/response correlation, timeout handling, and inbound permission request/response.
2. Test `SessionManager` full loop with `MockAgentAdapter` (start → stream → permission allow → follow-up message → stop).
3. Test `SessionReconciler` marks orphaned `RUNNING` sessions as `DISCONNECTED`/`FAILED` on boot.

## Testing
- `mvn test` passes all unit & integration tests.
- Smoke test with `APP_AGENT_PROVIDER=MOCK` via `curl`/WebSocket: create task → transition to `IN_PROGRESS` → observe worktree created + streamed events → send follow-up → cancel.

## Checklist
- [x] `CodingAgentClient` & `AgentCapabilities` decouple business services from ACP
- [x] `SandboxWsTransport` & `AcpJsonRpcClient` handle JSON-RPC 2.0 + `stderr` + exit cleanly
- [x] `AntigravityAcpAdapter` performs capability discovery and normalizes events
- [x] `MockAgentAdapter` enables full offline dev & CI testing
- [x] `SessionManager` enforces lifecycle, idempotency, permissions, and cancel/resume
- [x] `SessionReconciler` reconciles orphaned sessions on backend restart
- [x] All Session REST endpoints and tests pass

## Implementation Progress
- **2026-12-16 17:28 UTC** — Step 1 completed: implemented `CodingAgentClient`, `AgentCapabilities`, `AgentSessionConfig`, `AgentSessionHandle`, `AgentEventListener`, `PermissionRequest`, `PermissionResponse`, and `AgentRegistry` under `agent/domain/`.
- **2026-12-16 17:29 UTC** — Step 2 completed: implemented `SandboxProcessInfo`, `SandboxWsTransport` (Java 21 `java.net.http.WebSocket` + `HttpClient` for `GET /processes` and `DELETE /processes/{sessionId}`), and `AcpJsonRpcClient` with Jackson 3 (`tools.jackson.*`).
- **2026-12-16 17:30 UTC** — Step 3 completed: implemented `AntigravityAcpAdapter` aligned with `context.md` §5 ACP spike findings (`initialize`, `session/new`, `session/prompt`, `session/cancel`, `session/load`, `session/update`, `session/request_permission`) and deterministic `MockAgentAdapter`.
- **2026-12-16 17:31 UTC** — Step 4 & Step 5 completed: implemented `SessionStatus`, `SessionStateMachine`, `DeliveryStatus`, `MessageRole`, `PermissionRecord`, `AgentSessionDocument`, `AgentMessageDocument`, Mongo repositories, `SessionException` + `GlobalExceptionHandler` mappings, `SessionManager` (wired as `@Primary` `TaskSessionTrigger`), `SessionReconciler` (`ApplicationReadyEvent`), and `SessionController` (all 11 REST endpoints).
- **2026-12-16 17:33 UTC** — Step 6 completed: added `AcpJsonRpcClientTest`, `SessionManagerTest`, `SessionReconcilerTest`, and `SessionControllerTest`. Verified `mvn test` passes 74/74 tests (55 existing + 19 new) with zero `com.fasterxml.jackson.*` imports.
