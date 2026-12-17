# AI Agent Workspace

A Kanban-driven workspace for orchestrating coding-agent sessions in isolated Git worktrees and a sandboxed execution container.

## Architecture

The project runs as two Docker Compose stacks connected by a shared bridge network (`agent-workspace-net`) and shared workspace volume (`agent-workspaces` mounted at `/workspaces` with UID/GID `1000:1000`):

- **Application Stack (`docker-compose.yml`)**:
  - **Frontend** (`agent-workspace-frontend`): React 19 + Vite + TypeScript + Tailwind CSS v4 served via Nginx (proxies `/api/` and `/ws/` to `backend:8080`).
  - **Backend** (`agent-workspace-backend`): Spring Boot 4 (Java 21 with Virtual Threads), MongoDB, Native WebSockets, Git worktree manager, and ACP session orchestrator.
  - **MongoDB** (`agent-workspace-mongodb`): MongoDB 7 for boards, tasks, repositories, settings, sessions, and event streams.
- **Sandbox Stack (`sandbox/docker-compose.yml`)**:
  - **Agent Sandbox** (`agent-sandbox`): Non-root Node.js container with a zero-dependency WebSocket-to-stdio ACP bridge (`sandbox/bridge/`) that spawns the coding agent CLI (`agy acp --stdio`). Exposes **no host ports** and is reachable only from `backend` on `agent-workspace-net`.

---

## Prerequisites

- **Docker** and **Docker Compose** (v2+)
- *(Optional, for local development outside Docker)*: Java 21, Maven (`mvnd` or `mvn`), Node.js 22+

---

## Quick Start

### 1. Start Everything (Recommended)

Use the helper script to build and start both the Application stack and the Sandbox stack:

```bash
./scripts/dev-up.sh
```

### 2. Or Start Stacks Individually

Start the application stack first (automatically creates `agent-workspace-net` and `agent-workspaces`):

```bash
docker compose up -d --build
```

Then start the isolated sandbox stack:

```bash
docker compose -f sandbox/docker-compose.yml up -d --build
```

To start only the sandbox stack:

```bash
./scripts/dev-up.sh --sandbox-only
```

### 3. Check Running Services

```bash
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
```

### 4. Stop Services

```bash
docker compose -f sandbox/docker-compose.yml down
docker compose down
```

> Add `-v` to `docker compose down -v` if you also want to remove MongoDB data and the `agent-workspaces` volume.

---

## How to Access

Once the containers are running, access the services at:

| Service | URL / Address | Notes |
|---|---|---|
| **Web UI (Frontend)** | `http://localhost:5173` | Main application UI (Nginx proxies `/api/*` and `/ws/*` to backend) |
| **Backend REST API** | `http://localhost:8080/api` | Direct Spring Boot API access |
| **Backend Health** | `http://localhost:8080/actuator/health` | Spring Boot Actuator health endpoint |
| **MongoDB** | `mongodb://localhost:27017/agent_workspace` | Database instance |
| **Agent Sandbox** | `http://agent-sandbox:7070` *(internal only)* | No host port exposed; reachable only inside `agent-workspace-net` |

---

## How to Use

### 1. Configure Workspace & Repositories (`/settings`)
1. Open `http://localhost:5173` and navigate to **Settings** (`http://localhost:5173/settings`).
2. Add a Git repository (clone URL, default branch, or local path under `/workspaces`).
3. Configure agent provider settings and any required environment variables/secrets (stored write-only).

### 2. Manage Tasks on the Kanban Board (`/`)
1. Open the **Kanban Board** at `http://localhost:5173/`.
2. Create tasks linked to a registered repository.
3. Drag and drop tasks across board columns to track workflow state and trigger or manage agent runs.
4. Click any task card to open its **Task Workspace**.

### 3. Work with an Agent Session (`/tasks/:taskId`)
Inside the Task Workspace you can:
- **Chat**: Send prompts and follow-up instructions to the coding agent in real time over WebSocket.
- **Permissions**: Review and approve/deny tool or command permission requests from the agent.
- **Activity & Terminal**: Inspect live structured agent events and raw `stderr` terminal output.
- **Files, Diff & Git**: Browse changed files, inspect unified Git diffs in the task's isolated worktree, and view Git status.
- **Session Info**: Monitor session status, reconnect state, and cancel or restart sessions.

---

## Configuration

### Backend Environment Variables (`docker-compose.yml`)

| Variable | Default | Description |
|---|---|---|
| `SPRING_DATA_MONGODB_URI` | `mongodb://mongodb:27017/agent_workspace` | MongoDB connection URI |
| `WORKSPACE_ROOT` | `/workspaces` | Root directory for cloned repos and Git worktrees |
| `SANDBOX_BRIDGE_URL` | `http://agent-sandbox:7070` | Sandbox bridge HTTP base URL |
| `SANDBOX_BRIDGE_WS_URL` | `ws://agent-sandbox:7070` | Sandbox bridge WebSocket base URL |
| `AGENT_PROVIDER` | `ANTIGRAVITY` | Agent adapter (`ANTIGRAVITY` or `MOCK` for local testing without `agy`) |

### Sandbox Environment Variables (`sandbox/docker-compose.yml`)

| Variable | Default | Description |
|---|---|---|
| `BRIDGE_PORT` | `7070` | Internal HTTP/WS port for the ACP bridge |
| `WORKSPACE_ROOT` | `/workspaces` | Shared workspace mount path |
| `AGENT_CLI_BIN` | `agy` | Coding agent CLI executable inside the sandbox |
| `AGENT_CLI_ARGS` | `acp --stdio` | Arguments passed to the coding agent CLI |

> **Tip**: If `agy` is not installed inside the `agent-sandbox` container yet, you can test the full UI and session flow by setting `AGENT_PROVIDER=MOCK` on the `backend` service in `docker-compose.yml`.

---

## Local Development & Testing

### Backend (Spring Boot 4 / Java 21)

```bash
cd backend
mvnd test          # or: mvn test
mvnd spring-boot:run
```

### Frontend (React 19 / Vite)

```bash
cd frontend
npm install
npm run dev        # starts Vite dev server on http://localhost:5173
npm test           # runs Vitest suite
npm run build      # type-checks and builds production bundle
```

### Sandbox ACP Bridge (Node.js 22)

```bash
node --test sandbox/bridge/server.test.mjs
```

---

## Project Structure

```text
.
├── docker-compose.yml          # App stack (MongoDB, Backend, Frontend)
├── sandbox/
│   ├── docker-compose.yml      # Isolated sandbox stack (agent-sandbox)
│   ├── Dockerfile
│   └── bridge/                 # Zero-dependency Node.js WS-to-stdio ACP bridge
├── backend/                    # Spring Boot 4 (Java 21) API, WS & Git worktree manager
├── frontend/                   # React 19 + Vite + Tailwind CSS v4 SPA
└── scripts/
    ├── dev-up.sh               # Starts both stacks on agent-workspace-net
    └── acp-spike.mjs           # CLI protocol spike script for agy acp
```

---

## Troubleshooting

- **Ports already in use (`5173`, `8080`, `27017`)**: Stop conflicting local services or update the host port mappings in `docker-compose.yml`.
- **Inspect container logs**:
  ```bash
  docker compose logs -f backend
  docker compose logs -f frontend
  docker compose -f sandbox/docker-compose.yml logs -f agent-sandbox
  ```
- **Verify sandbox bridge health from inside the container**:
  ```bash
  docker exec agent-sandbox node -e "fetch('http://localhost:7070/health').then(r=>r.text()).then(console.log)"
  ```
