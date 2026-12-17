# Phase 03: Workspace Manager (Git Worktree) & Event/WS Gateway

## Overview
Implement the `workspace` module to provision isolated Git worktrees and inspect Git status, diffs, and commits deterministically on `/workspaces`, and implement the `event` module with MongoDB persistence, atomic per-session sequencing, and Native Spring WebSocket broadcasting (`/ws/workspaces/{workspaceId}` and `/ws/sessions/{sessionId}`).

## Prerequisites
- Phase 02 completed (Spring Boot 4, MongoDB, `SequenceCounterService`)
- `git` available on host / in `backend` container

## Phase Size Validation
- **Target**: 300–500 lines, 8–10 files max, 5–7 steps max
- **Actual**: 9 files, 5 steps

## Files

| Action | File | Purpose |
|---|---|---|
| Create | `backend/src/main/java/com/agentworkspace/workspace/domain/WorkspaceModels.java` | Records: `WorktreeInfo`, `ChangedFile`, `FileChangeStatus`, `GitStatusInfo`, `GitCommitInfo`, `GitDiffResult` |
| Create | `backend/src/main/java/com/agentworkspace/workspace/git/GitCommandRunner.java` | Safe `ProcessBuilder` wrapper (timeout, stdout/stderr capture, no shell injection) |
| Create | `backend/src/main/java/com/agentworkspace/workspace/application/GitWorktreeService.java` | Create/cleanup worktree, list changed files, per-file diff, git status & log, per-repo lock |
| Create | `backend/src/main/java/com/agentworkspace/event/domain/EventType.java` | Normalized event types from Spec §6.5 (`SESSION_STARTED`, `AGENT_MESSAGE`, `TOOL_ACTIVITY`, etc.) |
| Create | `backend/src/main/java/com/agentworkspace/event/domain/AgentEventDocument.java` | MongoDB document with unique compound index `(sessionId, sequence)` + `EventEnvelope` DTO |
| Create | `backend/src/main/java/com/agentworkspace/event/application/EventService.java` | Persist normalized event with atomic `sequence`, publish to WS gateway, query `afterSequence` |
| Create | `backend/src/main/java/com/agentworkspace/event/realtime/WebSocketConfig.java` | Register Native Spring `TextWebSocketHandler` endpoints `/ws/workspaces/{workspaceId}` & `/ws/sessions/{sessionId}` |
| Create | `backend/src/main/java/com/agentworkspace/event/realtime/RealtimeGateway.java` | Thread-safe session/workspace subscriber registry + JSON broadcast with Jackson 3 |
| Create | `backend/src/test/java/com/agentworkspace/workspace/GitWorktreeServiceTest.java` | Integration tests against a real temporary Git repository (`@TempDir`) |

## Steps

### Step 1: Implement Safe `GitCommandRunner`

**Goal**: Execute Git commands reliably without shell injection or hung processes.

**Instructions**:
1. Create `GitCommandRunner` using `ProcessBuilder(List<String> args)` directly (never `sh -c`).
2. Enforce command timeout (e.g., 30s default) and read stdout/stderr concurrently using Java 21 virtual threads to avoid pipe deadlocks.
3. Validate working directory is canonicalized and inside configured `app.workspace.root` (or configured `Repository.localPath`).
4. Return `GitCommandResult(int exitCode, String stdout, String stderr)` and throw `WorkspaceException` with clean user-facing message + detailed backend log on failure.

### Step 2: Implement `GitWorktreeService`

**Goal**: Provision isolated Git worktrees per session and compute Git status/diff/commits independent of agent events (Spec §4.3 & §5.2).

**Instructions**:
1. Synchronize worktree creation per repository ID (`ConcurrentHashMap<String, ReentrantLock>`) to prevent `.git/worktrees` lock contention.
2. `createWorktree(RepositoryDocument repo, String taskKey, String sessionId)`:
   - Ensure base repo exists locally (or clone bare/local mirror into `/workspaces/repos/{repoId}` if only `cloneUrl` is provided).
   - Compute branch name: `agent/{taskKey.toLowerCase()}-{shortSessionId}` and path: `{workspaceRoot}/worktrees/{sessionId}`.
   - Run `git worktree add -b <branchName> <worktreePath> <baseBranch>`.
   - Return `WorktreeInfo(worktreePath, branchName, baseBranch)`.
3. `getChangedFiles(String worktreePath)`:
   - Run `git status --porcelain=v1 -uall` and parse `A` (Added/Untracked `??`), `M` (Modified), `D` (Deleted), `R` (Renamed).
4. `getDiff(String worktreePath, String filePath)`:
   - Run `git diff HEAD -- <filePath>` (and for untracked files, format unified diff or file content preview).
5. `getGitInfo(String worktreePath)`:
   - Return branch name, worktree path, clean/dirty flag, ahead/behind counts, and recent commits (`git log -n 20 --pretty=format:%H|%an|%aI|%s`).
6. `removeWorktree(String worktreePath, boolean force)`:
   - **Safety rule (Spec §9.3)**: Check `git status --porcelain`; if dirty and `!force`, refuse deletion and throw `WorkspaceException("Worktree has uncommitted changes")`.

### Step 3: Implement Normalized Event Store (`EventService`)

**Goal**: Persist every session event with a strictly ordered per-session `sequence` and raw payload for debugging.

**Instructions**:
1. Define `EventType` enum matching Spec §6.5:
   `SESSION_STARTED`, `SESSION_STATUS_CHANGED`, `USER_MESSAGE`, `AGENT_MESSAGE`, `AGENT_THOUGHT_OR_PROGRESS`, `TOOL_ACTIVITY`, `PERMISSION_REQUESTED`, `PERMISSION_RESOLVED`, `FILE_CHANGED`, `COMMAND_OUTPUT`, `SESSION_COMPLETED`, `SESSION_FAILED`, `SESSION_DISCONNECTED`.
2. Create `AgentEventDocument` with `@CompoundIndex(name = "session_seq_idx", def = "{'sessionId': 1, 'sequence': 1}", unique = true)`.
3. Implement `EventService.recordAndPublish(String workspaceId, String taskId, String sessionId, EventType type, Map<String, Object> payload, Object rawPayload)`:
   - Obtain `long seq = sequenceCounterService.nextEventSequence(sessionId)`.
   - Save `AgentEventDocument` to MongoDB.
   - Build `EventEnvelope(eventId, taskId, sessionId, eventType, occurredAt, sequence, payload)`.
   - Broadcast via `RealtimeGateway.broadcastToSession(sessionId, envelope)` and (for status/task-level events) `RealtimeGateway.broadcastToWorkspace(workspaceId, envelope)`.
4. Implement `EventService.findEventsAfter(String sessionId, long afterSequence, int limit)` for reconnect catch-up.

### Step 4: Implement Native Spring WebSocket Gateway

**Goal**: Stream events in real time to `/ws/workspaces/{workspaceId}` and `/ws/sessions/{sessionId}` without STOMP overhead.

**Instructions**:
1. Create `RealtimeGateway extends TextWebSocketHandler`:
   - Maintain `ConcurrentHashMap<String, Set<WebSocketSession>> workspaceSubscribers` and `sessionSubscribers`.
   - Parse channel path on `afterConnectionEstablished` and register the session; remove on `afterConnectionClosed` / `handleTransportError`.
   - Support lightweight `{"type":"ping"}` → `{"type":"pong"}` heartbeat frames.
   - Serialize `EventEnvelope` with Jackson 3 `tools.jackson.databind.ObjectMapper` and send using `ConcurrentWebSocketSessionDecorator` (prevents concurrent send errors on virtual threads).
2. Create `WebSocketConfig implements WebSocketConfigurer` registering `RealtimeGateway` on `/ws/workspaces/*` and `/ws/sessions/*` with allowed origins.

### Step 5: Write Git Worktree & WebSocket Tests

**Goal**: Prove Git worktree isolation, dirty-check safety, and WebSocket event ordering.

**Instructions**:
1. In `GitWorktreeServiceTest`, initialize a real temporary Git repo in `@TempDir`, create a commit, call `createWorktree`, modify/add files, verify `getChangedFiles`, `getDiff`, `getGitInfo`, verify `removeWorktree(force=false)` refuses dirty worktree, and verify `removeWorktree(force=true)` cleans up cleanly.
2. Add unit test for `EventService` verifying monotonic `sequence` and `findEventsAfter(sessionId, lastSeq)`.

## Testing
- `mvn test` passes all `GitWorktreeServiceTest` and `EventServiceTest` cases.
- Manual/automated WebSocket smoke test confirms connecting to `/ws/sessions/test-1` receives JSON envelopes with `eventId` and `sequence`.

## Checklist
- [x] `GitCommandRunner` executes Git without shell injection and handles timeouts
- [x] `GitWorktreeService` creates worktrees, returns files/diff/commits, and protects dirty worktrees
- [x] `AgentEventDocument` has unique `(sessionId, sequence)` index
- [x] `EventService` atomically sequences, persists, and publishes events
- [x] Native WebSocket endpoints `/ws/workspaces/{id}` and `/ws/sessions/{id}` broadcast JSON envelopes safely
- [x] Tests pass

## Implementation Progress
- **2026-12-16T17:24:26Z**: Completed all 5 steps of Phase 03:
  - Implemented `workspace/domain` records/enum (`FileChangeStatus`, `WorktreeInfo`, `ChangedFile`, `GitCommitInfo`, `GitStatusInfo`, `GitDiffResult`), safe virtual-thread `GitCommandRunner` + `GitCommandResult` (timeout, canonicalized root boundary enforcement, no shell injection), and `GitWorktreeService` (per-repo `ReentrantLock`, worktree creation, porcelain v1 status parsing, tracked & untracked diffs with path traversal protection, git status/log, and dirty-worktree removal safeguard).
  - Implemented `event` module (`EventType`, `AgentEventDocument` with unique `session_seq_idx` compound index, `EventEnvelope`, `AgentEventMongoRepository`, and `EventService` with atomic per-session sequencing and `findEventsAfter` catch-up).
  - Implemented `event/realtime` Native Spring WebSocket gateway (`RealtimeGateway` using Jackson 3 `tools.jackson.databind.ObjectMapper` and `ConcurrentWebSocketSessionDecorator`, ping/pong heartbeats, subscriber isolation) and `WebSocketConfig` (`/ws/workspaces/*`, `/ws/sessions/*`).
  - Added `GitWorktreeServiceTest` (4 integration tests against real `@TempDir` Git repo), `EventServiceTest` (2 unit tests), and `RealtimeGatewayTest` (4 unit tests).
  - Verified with `mvn test` in `backend/`: **55 tests run, 0 failures, 0 errors, 0 skipped** (45 existing + 10 new). Confirmed zero `com.fasterxml.jackson.*` imports.
