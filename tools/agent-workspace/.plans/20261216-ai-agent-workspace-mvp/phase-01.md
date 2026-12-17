# Phase 01: Infrastructure, Docker Topology & Sandbox ACP Bridge

## Overview
Establish the dual Docker Compose topology (App stack + Sandbox stack) connected via a shared external Docker network (`agent-workspace-net`) and shared volume (`agent-workspaces` mounted at `/workspaces`), implement the lightweight Node.js WS-to-stdio ACP Bridge inside `agent-sandbox`, and run a live CLI spike against `agy acp --stdio`.

## Prerequisites
- Docker Desktop / Engine running locally (`docker version` verified)
- Node.js 22+ available locally for bridge testing
- Antigravity CLI (`agy`) available for the ACP protocol spike

## Phase Size Validation
- **Target**: 300–500 lines, 8–10 files max, 5–7 steps max
- **Actual**: 9 files, 5 steps

## Files

| Action | File | Purpose |
|---|---|---|
| Create | `docker-compose.yml` | App stack: `mongodb` 7, `backend`, `frontend` on `agent-workspace-net` |
| Create | `sandbox/docker-compose.yml` | Separate sandbox stack: `agent-sandbox` (non-root, no host ports) on `agent-workspace-net` |
| Create | `sandbox/Dockerfile` | Hardened sandbox image with non-root `agent` user, `git`, Node.js, `agy` mount/install |
| Create | `sandbox/bridge/package.json` | Minimal Node.js ESM package (`ws` dependency) |
| Create | `sandbox/bridge/server.mjs` | WS-to-stdio ACP Bridge (`WS /acp/:sessionId`, `GET /processes`, `DELETE /processes/:id`, `GET /health`) |
| Create | `sandbox/bridge/process-registry.mjs` | Process group spawn (`detached: true`), `SIGTERM→SIGKILL` cleanup, PID tracking |
| Create | `sandbox/bridge/server.test.mjs` | Automated test for bridge framing (`stdin`/`stdout`/`stderr`/exit/kill) using a mock CLI |
| Create | `scripts/dev-up.sh` | Helper script to create `agent-workspace-net` + `agent-workspaces` and start both stacks |
| Create | `scripts/acp-spike.mjs` | Spike script to verify live `agy acp --stdio` `initialize` + `session/new` capabilities |

## Steps

### Step 1: Create Shared Network & Dual Docker Compose Files

**Goal**: Separate the Control Plane (`docker-compose.yml`) from the Execution Plane (`sandbox/docker-compose.yml`) while sharing `agent-workspace-net` and `/workspaces`.

**Instructions**:
1. Define external network `agent-workspace-net` and external volume `agent-workspaces` in both compose files.
2. In `docker-compose.yml`, define `mongodb` (7.x with healthcheck and persistent volume), `backend` (Spring Boot 4, mounts `agent-workspaces:/workspaces`, sets `SANDBOX_BRIDGE_URL=http://agent-sandbox:7070` and `SANDBOX_BRIDGE_WS_URL=ws://agent-sandbox:7070`), and `frontend`.
3. In `sandbox/docker-compose.yml`, define `agent-sandbox` with **no** `ports:` mapping (internal network only), `agent-workspaces:/workspaces`, resource limits (`cpus`, `mem_limit`), and `SANDBOX_CLI_CMD=agy`.
4. Add `scripts/dev-up.sh` that idempotently creates the network & volume (`docker network create agent-workspace-net || true`, `docker volume create agent-workspaces || true`).

**Code**:
```yaml
# sandbox/docker-compose.yml
services:
  agent-sandbox:
    build:
      context: .
      dockerfile: Dockerfile
    container_name: agent-sandbox
    user: "1000:1000"
    environment:
      - BRIDGE_PORT=7070
      - WORKSPACE_ROOT=/workspaces
      - AGENT_CLI_BIN=agy
      - AGENT_CLI_ARGS=acp --stdio
    volumes:
      - agent-workspaces:/workspaces
    networks:
      - agent-workspace-net
    deploy:
      resources:
        limits:
          cpus: "2.0"
          memory: 4G
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://localhost:7070/health').then(r=>process.exit(r.ok?0:1))"]
      interval: 10s
      timeout: 3s
      retries: 3

networks:
  agent-workspace-net:
    external: true

volumes:
  agent-workspaces:
    external: true
```

### Step 2: Implement Process Registry with Safe Process-Group Shutdown

**Goal**: Spawn each `agy acp --stdio` process in its own process group (`detached: true`) so stopping a session kills child processes cleanly without orphans.

**Instructions**:
1. Create `sandbox/bridge/process-registry.mjs`.
2. Validate `cwd` is strictly inside `WORKSPACE_ROOT` (prevent path traversal outside `/workspaces`).
3. Spawn the CLI using `child_process.spawn(bin, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] })`.
4. Track active sessions in a `Map<sessionId, { pid, cwd, startedAt, proc }>`.
5. Implement `terminate(sessionId, graceMs = 5000)`: send `process.kill(-proc.pid, 'SIGTERM')`, wait up to `graceMs`, then send `process.kill(-proc.pid, 'SIGKILL')` if still alive.
6. Handle `SIGINT`/`SIGTERM` on the bridge server to gracefully shut down all active child process groups.

### Step 3: Implement WS-to-stdio ACP Bridge Server

**Goal**: Bridge ACP JSON-RPC NDJSON frames and separate `stderr` logs over WebSocket on `agent-workspace-net`.

**Instructions**:
1. Create `sandbox/bridge/package.json` (`"type": "module"`, dependency `ws`) and `sandbox/bridge/server.mjs`.
2. Define a clean, minimal envelope between Backend and Sandbox Bridge:
   - Client → Bridge: `{ "type": "stdin", "data": "<json-rpc-line>" }` or `{ "type": "kill" }`
   - Bridge → Client:
     - `{ "type": "started", "pid": 1234 }`
     - `{ "type": "stdout", "data": "<json-rpc-line>" }`
     - `{ "type": "stderr", "data": "<log-line>" }`
     - `{ "type": "exit", "code": 0, "signal": null }`
     - `{ "type": "error", "message": "..." }`
3. Expose HTTP endpoints on port `7070`:
   - `GET /health` → `{ "status": "ok", "activeProcesses": N }`
   - `GET /processes` → list of `{ sessionId, pid, cwd, startedAt }` (for Backend restart reconciliation)
   - `DELETE /processes/:sessionId` → terminates the process group and returns `204`
4. Expose WebSocket upgrade at `WS /acp/:sessionId?cwd=/workspaces/...`:
   - Validate `cwd`, spawn process via `ProcessRegistry`, buffer `stdout`/`stderr` by newline (`\n`), emit frames, and write `stdin` frames + `\n` to `proc.stdin`.
   - When the WebSocket closes unexpectedly, keep or terminate based on query param `keepAliveOnDisconnect=false` (default `false` in MVP; allows clean reconnect experiments).

### Step 4: Build Sandbox Dockerfile

**Goal**: Package a non-root container image capable of running the bridge and `agy acp --stdio`.

**Instructions**:
1. Create `sandbox/Dockerfile` based on `node:22-bookworm-slim`.
2. Install `git`, `ca-certificates`, `curl`; create non-root user `agent` (UID 1000).
3. Copy `bridge/` and install production dependencies (`npm ci --omit=dev`).
4. Support mounting or installing the `agy` CLI binary and credentials via environment/volume (never baking secrets into the image).
5. Set `USER agent` and `CMD ["node", "/app/bridge/server.mjs"]`.

### Step 5: Run Live `agy acp --stdio` Protocol Spike & Bridge Unit Tests

**Goal**: Validate Spec §12 unknowns early before writing the Java ACP adapter.

**Instructions**:
1. Write `sandbox/bridge/server.test.mjs` using Node's built-in `node:test` runner and a tiny echo/stderr stub script to verify: spawn, `stdout` NDJSON framing, `stderr` separation, `GET /processes`, and `DELETE /processes/:id` process-group kill.
2. Write `scripts/acp-spike.mjs` to spawn `agy acp --stdio` locally, send JSON-RPC `initialize`, record exact `capabilities` returned by `agy`, test `session/new` and `session/prompt`, and document the observed JSON-RPC method names & payload shapes in `.plans/20261216-ai-agent-workspace-mvp/context.md`.

## Testing
- Run `node --test sandbox/bridge/server.test.mjs` — all bridge framing and process-group kill tests pass.
- Run `docker compose -f sandbox/docker-compose.yml up -d --build` and verify `agent-sandbox` healthcheck is healthy and unreachable from host ports.
- Run `node scripts/acp-spike.mjs` and capture real `agy acp --stdio` capabilities response.

## Checklist
- [x] Dual Docker Compose files and `scripts/dev-up.sh` created
- [x] `ProcessRegistry` validates `cwd` and terminates process groups safely
- [x] `server.mjs` implements `WS /acp/:sessionId`, `GET /processes`, `DELETE /processes/:id`, `GET /health`
- [x] `sandbox/Dockerfile` created as non-root `agent` (UID 1000) user *(note: compose YAML validated via `docker compose config`; live container build deferred until Docker daemon is started)*
- [x] Bridge unit tests pass (`node --test sandbox/bridge/server.test.mjs` — 4/4 passing)
- [x] Live `agy acp --stdio` spike completed and findings recorded in `context.md`

## Implementation Progress
- **2026-12-16 17:10Z** — Step 1 completed: created `docker-compose.yml`, `sandbox/docker-compose.yml`, and executable `scripts/dev-up.sh`; validated both compose files with `docker compose config --quiet`.
- **2026-12-16 17:11Z** — Step 2 completed: implemented `sandbox/bridge/process-registry.mjs` with symlink-safe `cwd` validation inside `WORKSPACE_ROOT`, `detached: true` process-group spawning, and `SIGTERM → SIGKILL` process-group termination.
- **2026-12-16 17:12Z** — Step 3 completed: implemented zero-dependency RFC 6455 WebSocket + HTTP bridge in `sandbox/bridge/server.mjs` and `sandbox/bridge/package.json` (`WS /acp/:sessionId`, `GET /health`, `GET /processes`, `DELETE /processes/:sessionId`).
- **2026-12-16 17:13Z** — Step 4 completed: created hardened non-root `sandbox/Dockerfile` (`node:22-bookworm-slim`, UID/GID 1000 `agent` user, zero external npm install required).
- **2026-12-16 17:15Z** — Step 5 completed: wrote and ran `sandbox/bridge/server.test.mjs` (4/4 tests passing, including process-group grandchild kill and >126B WS frames) and ran live `scripts/acp-spike.mjs` against `agy acp --stdio` (`Antigravity ACP Server v1.5.32`), recording exact capabilities and payload shapes in `context.md`.
