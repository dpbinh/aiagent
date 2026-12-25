# Phase 03: Auth, Sessions REST API & Activity

## Overview
Boot the Fastify server with cookie auth and login rate limiting, the sessions service (create / list+reconcile / update / restart / delete), agy options endpoints, directory listing for the picker, and the activity poller + `/ws/events` broadcaster.

## Prerequisites
- Phase 02 completed.

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `server/src/index.ts` | Build + start Fastify app (`buildApp(config)` exported for tests) |
| Create | `server/src/auth.ts` | secure-session, login/logout/me routes, auth hook, rate limit, Origin check helper |
| Create | `server/src/sessions.ts` | Session service + `/api/sessions*` and `/api/agy/*` routes |
| Create | `server/src/dirs.ts` | `GET /api/dirs`, mkdir + git clone helpers used by create |
| Create | `server/src/activity.ts` | tmux activity poller + `/ws/events` broadcaster |
| Create | `server/scripts/hash-password.ts` | CLI: prints bcrypt hash for `.env` |
| Create | `server/test/auth.test.ts` | Auth + rate limit tests via `app.inject` |
| Create | `server/test/sessions.test.ts` | Sessions API with real tmux + mock agy |

## Steps

### Step 1: App bootstrap (`index.ts`)
**Goal**: testable app factory.
**Instructions**:
- `buildApp(config, deps?)` registers in order: `@fastify/websocket`, auth plugin, routes (`sessions`, `dirs`, later `files`, `ws`), `@fastify/static` for `web/dist` (prod only) with SPA fallback (`setNotFoundHandler` → `index.html` for non-`/api` GET).
- `trustProxy: true` (behind Caddy), `bodyLimit` 1 MB (uploads use multipart limits separately), logger `pino` level from `LOG_LEVEL`.
- `main()` → `loadConfig`, `ensureDirs`, `store.load()`, `sessions.reconcile()`, `activity.start()`, `listen`. Graceful shutdown on SIGTERM/SIGINT: stop poller, close WS, `app.close()` — **never** kill tmux sessions.
- `GET /api/health` → `{ ok: true }` (no auth).

### Step 2: Auth (`auth.ts`)
**Goal**: single-password login with encrypted cookie.
**Instructions**:
- Register `@fastify/secure-session` with `key: Buffer.from(cfg.sessionSecret, 'hex')`, cookie `{ path: '/', httpOnly: true, secure: cfg.cookieSecure, sameSite: 'strict', maxAge: 30 days }`.
- `POST /api/auth/login { password }` → `bcrypt.compare(password, cfg.passwordHash)`; on success `request.session.set('auth', { at: Date.now() })` → 204; on failure 401 after constant ~300 ms delay.
- Rate limit (in-memory, by `request.ip`): max 5 failures / 15 min → 429 with `retryAfter`. Reset on success. Prune map periodically.
- `POST /api/auth/logout` → delete session → 204. `GET /api/auth/me` → 200 `{ authenticated: true }` or 401.
- Global `onRequest` hook: allow `/api/health`, `/api/auth/login`, static assets and SPA routes; require auth for `/api/*` and `/ws/*`.
- `assertWsAllowed(request)`: auth cookie valid **and** `Origin` header host equals `Host` header (CSWSH protection); used by WS routes before upgrade handling.
- `scripts/hash-password.ts`: reads password from stdin (no echo when TTY), prints bcrypt hash (cost 12). Root script `npm run hash-password`.

### Step 3: Directory helpers (`dirs.ts`)
**Goal**: directory picker + create-session directory resolution.
**Instructions**:
- `GET /api/dirs?path=<rel>` → `DirListing` of **directories only** (hide dotfiles except when `?hidden=1`), sorted by name.
- `prepareCwd(req: CreateSessionRequest): Promise<string>`:
  - `existing` → `resolveExisting(root, path)`; must be a directory.
  - `new` → `resolveNew(root, path, { mustNotExist: true })`; `mkdir -p`.
  - `clone` → validate `gitUrl` against `/^(https:\/\/|ssh:\/\/|git@)[^\s]+$/`; target `resolveNew(...)`; `run('git', ['clone', '--', gitUrl, target], { timeoutMs: 10 min, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })`. On failure remove partial target and return 422 with git stderr (trimmed, token-redacted).
- GH_TOKEN usage: Phase 07 configures a git credential helper in the image; nothing token-specific here.

### Step 4: Sessions service + routes (`sessions.ts`)
**Goal**: full session lifecycle.
**Instructions**:
- `reconcile(): Promise<Session[]>` — `live = tmux.listSessions()`; for each meta: `status = live.has(id) ? meta.view : 'stopped'`; attach `activityAt` from activity cache. Orphan tmux sessions (`agyweb-*` without meta) are adopted as `{ name: id, cwd: WORKSPACE_ROOT, mode: 'default', view: 'detached' }` so nothing is invisible.
- Routes:
  - `GET /api/sessions` → `reconcile()` sorted by `order`.
  - `POST /api/sessions` (`CreateSessionRequest`, JSON schema validation): enforce `live count < maxSessions` (409 `max_sessions`); `cwd = prepareCwd`; `id = newId()`; snapshot conversation IDs (unless resuming); `tmux.newSession(id, cwd, buildLaunchCommand(buildAgyArgs(req)), { AGY_BIN })`; `store.create({... view: 'open', order: nextOrder(), conversationId: req.conversationId })`; fire-and-forget detector → on success `store.update(id, { conversationId })` + broadcast. Returns 201 `Session`.
  - `PATCH /api/sessions/:id` (`UpdateSessionRequest`) → validate name 1..60 chars; update store; broadcast.
  - `POST /api/sessions/:id/restart` → 409 if still alive; enforce max; re-check `cwd` still exists via `resolveExisting` (404 if gone); args from meta with `conversationId` → `-r`; if no conversationId, snapshot + detector again; `lastStartedAt = now`, `view = 'open'`.
  - `DELETE /api/sessions/:id` → abort detector, `tmux.killSession`, `store.remove`, broadcast. 204.
  - `GET /api/agy/models` → `{ models }` (on failure `{ models: [], error }` with 200 so UI falls back to free text).
  - `GET /api/agy/conversations` → `{ conversations }` (same fallback).
- `:id` param validated `^[a-z0-9]{10}$` (400 otherwise); unknown id → 404.

### Step 5: Activity + events (`activity.ts`)
**Goal**: instant status/activity push.
**Instructions**:
- `ActivityPoller` every 1 s: `tmux.activity()`; for each id whose timestamp increased vs last tick → emit `{ type: 'activity', sessionId, at }`. Also detect liveness changes (session vanished, e.g. user typed `exit` in bash) → broadcast fresh `sessions` list.
- Also accept `touch(id)` from the PTY bridge (Phase 04) for sub-second precision; throttle emits to 1/s per session.
- `GET /ws/events` (websocket route): `assertWsAllowed`; on connect send `{ type: 'sessions', sessions: await reconcile() }`; keep a `Set<WebSocket>`; `broadcast(msg)` helper exported and used by sessions routes; ping every 30 s, drop dead sockets.

## Testing
- `auth.test.ts`: login ok sets cookie; wrong password 401; 6th failure → 429; `/api/sessions` without cookie 401; with cookie 200; logout clears; `/api/health` public.
- `sessions.test.ts` (real tmux on test socket, `AGY_BIN=mock-agy.sh`, tmp workspace): create `existing`/`new` dir sessions → appears in list with `status: 'open'`; `new` on existing dir → 409; path traversal → 403; max sessions → 409; PATCH rename/detach; kill tmux session externally → list shows `stopped`; restart → alive again and mock receives `-r <uuid>` when conversationId set (assert via `capture-pane` showing `MOCK AGY -r ...`); DELETE removes; models/conversations endpoints parse mock output; clone with a local bare repo URL (`file://` disallowed by regex → use test override or a local `ssh://`-free path via dependency injection of the URL validator).
- Detector integration: mock-agy `conversations list` reads ids from a file the test appends to → session gets `conversationId`.

## Checklist
- [x] Step 1 app bootstrap
- [x] Step 2 auth
- [x] Step 3 dir helpers
- [x] Step 4 sessions service + routes
- [x] Step 5 activity + events WS
- [x] Tests pass
- [x] Code reviewed

## Implementation Progress

Completed Phase 03:
- Created [index.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/index.ts) with `buildApp(config, deps?)`, Fastify plugin registration (`@fastify/websocket`, auth, sessions, dirs, activity, prod `@fastify/static` + SPA fallback), `/api/health`, and graceful shutdown preserving tmux sessions.
- Created [auth.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/auth.ts) with `@fastify/secure-session`, `POST /api/auth/login` (bcrypt + ~300ms failure delay + 5 failures / 15 min IP rate limiter), `POST /api/auth/logout`, `GET /api/auth/me`, global `/api/*` & `/ws/*` `onRequest` guard, and `assertWsAllowed` CSWSH Origin/Host check.
- Created [dirs.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/dirs.ts) with `GET /api/dirs` (directories only, optional `?hidden=1`, sorted) and `prepareCwd` (`existing`, `new`, `clone` with injectable `validateGitUrl`, partial target cleanup, and token-redacted stderr).
- Created [sessions.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/sessions.ts) with `reconcile()` (including orphan `agyweb-*` adoption), CRUD/restart routes, conversation detector lifecycle, and `/api/agy/models` & `/api/agy/conversations` fallback endpoints.
- Created [activity.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/activity.ts) with 1s tmux activity & liveness poller, throttled `touch(id)`, and `/ws/events` WebSocket broadcaster with 30s ping/pong.
- Created [hash-password.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/scripts/hash-password.ts) and added `hash-password` scripts in root [package.json](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/package.json) and [package.json](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/package.json).
- Added [auth.test.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/test/auth.test.ts) and [sessions.test.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/test/sessions.test.ts); all 56 server tests, typecheck, and server build pass.
