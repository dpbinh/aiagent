# Phase 02: Backend Core — Spring Boot 4, MongoDB, Repo & Task API

## Overview
Bootstrap the Spring Boot 4.0.10 (Java 21, Jackson 3, Virtual Threads, Spring Data MongoDB) backend following Spec §13's modular monolith structure, and implement the Repository, Workspace Settings, and Kanban Task/Board REST APIs with strict transition rules and idempotency.

## Prerequisites
- Phase 01 completed (`mongodb` running via `docker-compose.yml` or local Docker)
- Java 21 and Maven (`mvn`) available

## Phase Size Validation
- **Target**: 300–500 lines, 8–10 files max, 5–7 steps max
- **Actual**: 10 files (core config + 3 feature slices + tests), 6 steps

## Files

| Action | File | Purpose |
|---|---|---|
| Create | `backend/pom.xml` | Spring Boot 4.0.10 parent, Java 21, MongoDB, WebMVC, WebSocket, Validation, Actuator, Testcontainers |
| Create | `backend/src/main/resources/application.yml` | MongoDB URI, Virtual Threads (`spring.threads.virtual.enabled=true`), sandbox bridge URLs, workspace root |
| Create | `backend/src/main/java/com/agentworkspace/AgentWorkspaceApplication.java` | Main application entrypoint |
| Create | `backend/src/main/java/com/agentworkspace/common/SequenceCounterService.java` | Atomic MongoDB `$inc` counter for `TASK-N` keys and per-session `sequence` |
| Create | `backend/src/main/java/com/agentworkspace/common/GlobalExceptionHandler.java` | Standardized RFC-7807 / JSON error responses, correlation ID MDC filter |
| Create | `backend/src/main/java/com/agentworkspace/repository/RepositoryModule.java` | `RepositoryDocument`, `RepositoryMongoRepo`, `RepositoryService`, `RepositoryController` (`/api/repositories`) |
| Create | `backend/src/main/java/com/agentworkspace/settings/SettingsModule.java` | `WorkspaceSettingsDocument` (write-only masked secrets), `SettingsService`, `SettingsController` (`/api/settings`) |
| Create | `backend/src/main/java/com/agentworkspace/task/domain/TaskDocument.java` | `TaskDocument`, `TaskStatus`, `TaskPriority`, `TaskTransitionPolicy` |
| Create | `backend/src/main/java/com/agentworkspace/task/application/TaskService.java` | Task CRUD, board query, column ordering, transition validation, idempotency check |
| Create | `backend/src/main/java/com/agentworkspace/task/api/TaskController.java` | `/api/boards/{boardId}`, `/api/tasks`, `/api/tasks/{id}`, `/api/tasks/{id}/transition` |

> Note: During implementation, split `RepositoryModule` and `SettingsModule` into clean per-class files under `api/`, `application/`, `domain/`, `infrastructure/` matching Spec §13.

## Steps

### Step 1: Bootstrap Spring Boot 4.0.10 Maven Project

**Goal**: Create a compiling Spring Boot 4 + Java 21 project with explicit modular starters and Jackson 3 compatibility.

**Instructions**:
1. Create `backend/pom.xml` with parent `org.springframework.boot:spring-boot-starter-parent:4.0.10` and `<java.version>21</java.version>`.
2. Declare explicit Spring Boot 4 starters:
   - `spring-boot-starter-webmvc`
   - `spring-boot-starter-data-mongodb`
   - `spring-boot-starter-websocket`
   - `spring-boot-starter-validation`
   - `spring-boot-starter-actuator`
   - `spring-boot-starter-test` (test scope)
3. Configure `application.yml`:
   - `spring.threads.virtual.enabled: true`
   - `spring.data.mongodb.uri: ${MONGODB_URI:mongodb://localhost:27017/agent_workspace}`
   - `app.workspace.root: ${WORKSPACE_ROOT:/workspaces}`
   - `app.sandbox.http-url: ${SANDBOX_BRIDGE_URL:http://localhost:7070}`
   - `app.sandbox.ws-url: ${SANDBOX_BRIDGE_WS_URL:ws://localhost:7070}`
   - `app.agent.provider: ${AGENT_PROVIDER:ANTIGRAVITY}` (or `MOCK` for offline dev)
4. Remember Spring Boot 4 uses **Jackson 3** (`tools.jackson.databind.ObjectMapper`, `tools.jackson.databind.JsonNode`) — do not import `com.fasterxml.jackson.*` in new code.

**Code**:
```xml
<parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.0.10</version>
    <relativePath/>
</parent>
<properties>
    <java.version>21</java.version>
</properties>
```

### Step 2: Implement Common Infrastructure (Atomic Counters, Error Handling, CORS, Default Seeder)

**Goal**: Provide reliable atomic sequences in MongoDB and consistent error payloads.

**Instructions**:
1. Implement `SequenceCounterService` using `MongoTemplate.findAndModify` with `new Update().inc("seq", 1)` and `FindAndModifyOptions.options().returnNew(true).upsert(true)` on collection `counters`.
   - `nextTaskKey()` → returns `"TASK-" + seq` (starting from 101).
   - `nextEventSequence(String sessionId)` → returns monotonically increasing `long` per session.
2. Implement `GlobalExceptionHandler` (`@RestControllerAdvice`) mapping domain exceptions (`TaskTransitionException`, `ResourceNotFoundException`, `WorkspaceException`) to clean `{ code, message, correlationId, timestamp }` JSON.
3. Add a `StartupSeeder` (`ApplicationRunner`) that seeds the default `workspace_settings` (`_id = "default"`) if absent.
4. Configure CORS for local Vite dev (`http://localhost:5173`).

### Step 3: Implement Repository & Workspace Settings Modules

**Goal**: Allow configuring Git repositories and agent settings without leaking secrets to the UI or logs.

**Instructions**:
1. Create `RepositoryDocument` (`id`, `name`, `cloneUrl`, `localPath`, `defaultBranch`, `credentialRef`, `createdAt`, `updatedAt`).
2. Expose `GET /api/repositories`, `POST /api/repositories`, `PATCH /api/repositories/{id}`, `DELETE /api/repositories/{id}`.
3. Create `WorkspaceSettingsDocument` (`id = "default"`, `defaultRepositoryId`, `defaultProvider`, `cliExecutable`, `cliArgs`, `workspaceRoot`, `maxConcurrentSessions`, `autoStartOnInProgress`, `secretEnvNames` — store actual secret values in an encrypted/write-only store or env ref, NEVER return secret values in GET responses and NEVER log them).
4. Expose `GET /api/settings` and `PUT /api/settings`.

### Step 4: Implement Task Domain & Transition Policy

**Goal**: Enforce Spec §3.3 transition rules cleanly in pure Java.

**Instructions**:
1. Create `TaskStatus` enum: `BACKLOG`, `TODO`, `IN_PROGRESS`, `REVIEW`, `DONE`.
2. Create `TaskPriority` enum: `LOW`, `MEDIUM`, `HIGH`, `URGENT`.
3. Create `TaskDocument` (`id`, `boardId` default `"default"`, `taskKey` unique, `title`, `description`, `status`, `priority`, `labels`, `order`, `repositoryId`, `activeSessionId`, `createdBy`, `createdAt`, `updatedAt`) with compound index `(boardId, status, order)`.
4. Create `TaskTransitionPolicy`:
   - Allow `BACKLOG ↔ TODO`, `TODO → IN_PROGRESS`, `IN_PROGRESS → REVIEW`, `REVIEW → DONE`, `IN_PROGRESS → TODO` (with explicit `sessionAction`: `STOP` or `KEEP_RUNNING`), `REVIEW → IN_PROGRESS`.
   - Reject illegal jumps (e.g., `BACKLOG → DONE`, automatic `IN_PROGRESS → DONE` without review) with a descriptive `409 Conflict` / `400 Bad Request`.

### Step 5: Implement Task & Board REST APIs with Idempotency

**Goal**: Serve the Kanban board and support idempotent drag-and-drop transitions.

**Instructions**:
1. Implement `TaskController` matching Spec §8:
   - `GET /api/boards/{boardId}` → returns columns (`BACKLOG`..`DONE`) with ordered tasks + active session summary (status, provider, lastActivityAt, needsAttention).
   - `POST /api/tasks` → creates task with `SequenceCounterService.nextTaskKey()`.
   - `GET /api/tasks/{taskId}` → returns task detail.
   - `PATCH /api/tasks/{taskId}` → updates title, description, priority, labels, repositoryId, order.
   - `POST /api/tasks/{taskId}/transition` → accepts `{ targetStatus, order, sessionAction, idempotencyKey }`.
2. Store `idempotencyKey` in `idempotency_keys` collection (TTL 24h) so duplicate drag-drops (`Todo → In Progress` twice) return the existing result instead of spawning a second session.
3. Add a hook interface `TaskSessionTrigger` called on `Todo → In Progress` (no-op stub in Phase 02, wired to `SessionManager` in Phase 04).

### Step 6: Unit & Integration Tests

**Goal**: Verify transition rules, atomic counters, and REST APIs.

**Instructions**:
1. Write unit tests for `TaskTransitionPolicy` covering all valid and invalid transitions.
2. Write MockMvc / MongoDB integration tests for `TaskController` (create, update, board grouping, idempotent transition) and `SettingsController` (verify secrets are masked/never returned).

## Testing
- `mvn test` passes with 100% green unit & controller tests.
- Start `mongodb` via Docker Compose and run `mvn spring-boot:run`; verify `GET /actuator/health` and `GET /api/boards/default` return HTTP 200.

## Checklist
- [x] Spring Boot 4.0.10 + Java 21 + Jackson 3 project compiles cleanly
- [x] Atomic MongoDB counter generates `TASK-101`, `TASK-102`, ...
- [x] Repository & Settings APIs work and never leak secrets
- [x] Task transition policy enforces Spec §3.3 rules
- [x] Idempotency key prevents duplicate `Todo → In Progress` transitions
- [x] Unit & integration tests pass

## Implementation Progress
- **2026-12-16T17:16Z** — Step 1 completed: Bootstrapped Spring Boot `4.0.10` Maven project (`backend/pom.xml`, `application.yml`, `AgentWorkspaceApplication.java`) with Java 21, Virtual Threads (`spring.threads.virtual.enabled=true`), and modular Spring Boot 4 starters.
- **2026-12-16T17:17Z** — Step 2 completed: Implemented common infrastructure (`AppProperties`, `CorsConfig`, `CorrelationIdFilter`, `CounterDocument`, `SequenceCounterService`, domain exceptions, `GlobalExceptionHandler`, `StartupSeeder`).
- **2026-12-16T17:18Z** — Step 3 completed: Implemented `repository` (`/api/repositories`) and `settings` (`/api/settings`) feature modules with write-only masked secrets (`secretEnvNames` returned only; `secretEnvValues` never serialized or logged).
- **2026-12-16T17:18Z** — Step 4 completed: Implemented `task` domain (`TaskDocument`, `TaskStatus`, `TaskPriority`, `SessionAction`, `IdempotencyKeyDocument`, `TaskTransitionPolicy`) enforcing Spec §3.3 rules.
- **2026-12-16T17:19Z** — Step 5 completed: Implemented `TaskService`, `TaskController` (`/api/boards/{boardId}`, `/api/tasks`, `/api/tasks/{taskId}`, `/api/tasks/{taskId}/transition`), 24h TTL idempotency replay, and `TaskSessionTrigger` hook with default `NoOpTaskSessionTrigger` bean (`@ConditionalOnMissingBean`).
- **2026-12-16T17:20Z** — Step 6 completed: Added unit and `@WebMvcTest` MockMvc tests (`TaskTransitionPolicyTest`, `SequenceCounterServiceTest`, `TaskServiceTest`, `TaskControllerTest`, `SettingsControllerTest`, `RepositoryControllerTest`). `mvn test` passed: 45 tests run, 0 failures, 0 errors.
