# Phase 01: Scaffold, Shared Protocol & Guardrails

## Overview
Create the npm-workspaces monorepo (`shared/`, `server/`, `web/`), the shared types-only protocol, server config parsing, the `/workspace` path guard, and the atomic JSON metadata store — all unit-tested.

## Prerequisites
- Node 22 + npm available locally.
- User approval to run `npm install` (user rule).

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `package.json` | Root workspaces (`shared`, `server`, `web`), scripts `dev`, `build`, `test`, `lint` |
| Create | `tsconfig.base.json` | Strict shared TS config (ES2022, NodeNext/bundler per package) |
| Create | `.gitignore` | `node_modules`, `dist`, `.env`, `coverage`, `.data/` |
| Create | `shared/package.json` | `@agy-web/shared`, types-only, `exports: ./src/protocol.ts` |
| Create | `shared/src/protocol.ts` | Session DTOs, REST payloads, WS control/event messages |
| Create | `server/package.json` | Fastify deps + Vitest; scripts `dev` (tsx watch), `build` (tsc), `test` |
| Create | `server/tsconfig.json` | Extends base, `outDir: dist` |
| Create | `server/src/config.ts` | Env parsing with defaults and validation |
| Create | `server/src/path-guard.ts` | Realpath containment inside `WORKSPACE_ROOT` |
| Create | `server/src/store.ts` | Atomic JSON metadata store with serialized writes |
| Create | `server/test/path-guard.test.ts`, `server/test/store.test.ts` | Unit tests |

## Steps

### Step 1: Root workspace
**Goal**: one `npm install` at root sets up everything.
**Instructions**:
1. Root `package.json`:
   ```json
   {
     "name": "agy-web-terminal",
     "private": true,
     "workspaces": ["shared", "server", "web"],
     "scripts": {
       "dev": "npm run dev -w server & npm run dev -w web & wait",
       "build": "npm run build -w web && npm run build -w server",
       "test": "npm test -w server && npm test -w web",
       "typecheck": "tsc -p server --noEmit && tsc -p web --noEmit"
     },
     "engines": { "node": ">=22" }
   }
   ```
   (Use `trap 'kill 0' EXIT` in a tiny `scripts/dev.sh` if the `&` form leaves orphans; keep zero extra deps.)
2. `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `esModuleInterop`, `skipLibCheck`, `target ES2022`.
3. `.gitignore` as listed. Create `web/` placeholder only in Phase 05 (keep workspace entry; npm tolerates it once the folder exists — create `web/package.json` stub now with name `@agy-web/web` and a no-op `test` script so root scripts work).

### Step 2: Shared protocol (`shared/src/protocol.ts`)
**Goal**: single source of truth for server ⇄ web contracts. Types only, no runtime code.
**Instructions**:
```ts
export type SessionMode = 'default' | 'auto' | 'plan' | 'skip-permissions';
export type SessionView = 'open' | 'detached';
export type SessionStatus = SessionView | 'stopped';

export interface SessionMeta {
  id: string;               // [a-z0-9]{10}
  name: string;             // tab label, 1..60 chars
  cwd: string;              // absolute, inside WORKSPACE_ROOT
  model?: string;
  mode: SessionMode;
  conversationId?: string;  // detected or resumed uuid
  view: SessionView;        // user preference
  order: number;
  createdAt: string;        // ISO
  lastStartedAt: string;    // ISO
}
export interface Session extends SessionMeta {
  status: SessionStatus;    // 'stopped' if tmux session missing, else view
  activityAt?: number;      // epoch ms of last output
}

export type DirMode = 'existing' | 'new' | 'clone';
export interface CreateSessionRequest {
  name: string;
  dirMode: DirMode;
  path: string;             // relative to WORKSPACE_ROOT (target dir for new/clone)
  gitUrl?: string;          // required when dirMode = 'clone'
  model?: string;
  mode: SessionMode;
  conversationId?: string;
}
export interface UpdateSessionRequest { name?: string; view?: SessionView; order?: number }

export interface AgyModel { id: string; label: string }
export interface AgyConversation { id: string; size: string; modified: string; status: string; title: string }

export interface DirEntry { name: string; type: 'dir' | 'file' | 'symlink'; size: number; mtime: string }
export interface DirListing { path: string; entries: DirEntry[] }

// WS /ws/sessions/:id — text frames (binary frames carry raw terminal bytes)
export type TermClientMsg = { type: 'resize'; cols: number; rows: number } | { type: 'ping' };
export type TermServerMsg =
  | { type: 'pong' }
  | { type: 'exit' }                      // tmux client detached / session ended
  | { type: 'error'; message: string };

// WS /ws/events — server → client JSON
export type EventMsg =
  | { type: 'sessions'; sessions: Session[] }
  | { type: 'activity'; sessionId: string; at: number };

export interface ApiError { error: string; message: string }
```

### Step 3: Server package + config
**Goal**: typed, validated runtime config.
**Instructions**:
1. `server/package.json` deps: `fastify@^5`, `@fastify/websocket`, `@fastify/secure-session`, `@fastify/multipart`, `@fastify/static`, `node-pty@^1.1`, `bcryptjs`; dev: `typescript`, `tsx`, `vitest`, `@types/node`, `@types/bcryptjs`, `@types/ws`. `"type": "module"`. Reference shared via `"@agy-web/shared": "*"`.
2. `config.ts` exports `loadConfig(env = process.env)` returning a frozen object:
   - `port` (3000), `host` ('0.0.0.0'), `workspaceRoot` (`/workspace`; dev default `./.data/workspace` resolved absolute), `dataDir` (`$HOME/.agy-web`), `maxSessions` (10), `agyBin` ('agy'), `tmuxConf` (`/etc/tmux.conf`; dev default `docker/tmux.conf`), `tmuxSocket` ('agyweb'), `passwordHash` (required in production), `sessionSecret` (hex, ≥64 chars → 32 bytes; required in production), `cookieSecure` (true unless `NODE_ENV=development`), `trustProxy` (true).
   - Throw a descriptive error on missing required values when `NODE_ENV=production`; in development allow a dev password `dev` (hash generated at boot) and random secret with a loud warning.
3. Ensure `workspaceRoot` and `dataDir` exist (`mkdir -p`) at boot — done in index later, but expose `ensureDirs(config)` here.

### Step 4: Path guard (`path-guard.ts`)
**Goal**: every filesystem access is confined to `WORKSPACE_ROOT` (adapted from `agent-workspace/sandbox/bridge/process-registry.mjs`).
**Instructions**:
- `resolveExisting(root, rel): Promise<string>` — reject NUL bytes and absolute input outside root; `path.resolve(root, rel)`; `fs.realpath`; assert `real === rootReal || real.startsWith(rootReal + path.sep)`; else throw `PathError('outside_workspace')`.
- `resolveNew(root, rel): Promise<string>` — for paths that don't exist yet: realpath the parent with `resolveExisting`, validate basename (no `/`, not `.`/`..`, ≤255 bytes), return joined path; throw if target already exists when `mustNotExist`.
- `toRelative(root, abs)` for API responses.
- `rootReal` computed once (realpath of root) to handle macOS `/var` → `/private/var`.

### Step 5: Metadata store (`store.ts`)
**Goal**: durable session metadata without a DB.
**Instructions**:
- `class SessionStore { constructor(file) ; load(); list(): SessionMeta[]; get(id); create(meta); update(id, patch); remove(id) }`.
- File format: `{ "version": 1, "sessions": SessionMeta[] }`.
- Writes: serialize through a promise chain; write `file.tmp-<pid>-<n>`, `fsync`, `rename` over target. Create parent dir if missing.
- `load()` tolerates missing file (empty) and corrupt JSON (rename to `sessions.json.corrupt-<ts>`, start empty, log warning).
- `nextOrder()` = max(order)+1.
- ID generator `newId()` = 10 chars from `crypto.randomBytes` mapped to `[a-z0-9]`.

## Testing
- `path-guard.test.ts` (tmp dir root): accepts nested path; rejects `../`, absolute outside path, NUL byte, symlink pointing outside root, symlink inside root allowed; `resolveNew` rejects bad basenames and existing target.
- `store.test.ts`: create/update/remove persist across new instance; concurrent `update` calls all applied (no lost writes); corrupt file handled; `.tmp` files not left behind.
- `npm test -w server` green; `npm run typecheck` green.

## Checklist
- [x] Step 1 root workspace
- [x] Step 2 shared protocol
- [x] Step 3 server package + config
- [x] Step 4 path guard
- [x] Step 5 metadata store
- [x] Tests pass
- [x] Code reviewed

## Implementation Progress

- **2026-12-25T19:15:30Z** — Step 1: Created root workspace (`package.json`, `tsconfig.base.json`, `.gitignore`) and stubbed `web/` (`web/package.json`, `web/tsconfig.json`, `web/src/main.ts`) so root `typecheck` and `test` scripts succeed prior to Phase 05. Used `sh -c 'trap "kill 0" EXIT; ...'` in root `dev` script to avoid orphan processes without extra deps.
- **2026-12-25T19:15:40Z** — Step 2: Created `@agy-web/shared` (`shared/package.json`, `shared/src/protocol.ts`) with types-only contracts for sessions, agy metadata, file listings, WS terminal/event messages, and API errors.
- **2026-12-25T19:16:00Z** — Step 3: Created `server/package.json`, `server/tsconfig.json`, and `server/src/config.ts` (`loadConfig`, `ensureDirs`). Enforces `APP_PASSWORD_HASH` and `SESSION_SECRET` (hex >= 64 chars) in `production`, and generates a `'dev'` bcrypt hash and ephemeral secret with console warnings in non-production.
- **2026-12-25T19:16:10Z** — Step 4: Created `server/src/path-guard.ts` (`PathError`, `resolveExisting`, `resolveNew`, `toRelative`) using `fs.realpath` containment checks against `realpath(workspaceRoot)`, preventing traversal, NUL bytes, symlink escapes, and dangling symlink overwrites.
- **2026-12-25T19:16:20Z** — Step 5: Created `server/src/store.ts` (`SessionStore`, `newId`) with promise-serialized read-modify-write operations, atomic temp-file + `fsync` + `rename` writes, corrupt-file quarantine, and unbiased 10-char `[a-z0-9]` ID generation.
- **2026-12-25T19:16:48Z** — Verification: Ran `npm install`, `npm test -w server` (3 files, 22 tests passed), `npm run typecheck`, and `npm run build -w server`. Noted npm 12 blocked install scripts for `node-pty`, `esbuild`, and `fsevents` by default (`allowScripts`); will matter when PTY/Vite runtime is exercised in Phase 02/05.

### Files Created
- `package.json`, `tsconfig.base.json`, `.gitignore`, `package-lock.json`
- `shared/package.json`, `shared/src/protocol.ts`
- `web/package.json`, `web/tsconfig.json`, `web/src/main.ts`
- `server/package.json`, `server/tsconfig.json`
- `server/src/config.ts`, `server/src/path-guard.ts`, `server/src/store.ts`
- `server/test/config.test.ts`, `server/test/path-guard.test.ts`, `server/test/store.test.ts`

### Files Modified
- `.plans/agy-web-terminal/phase-01.md`
