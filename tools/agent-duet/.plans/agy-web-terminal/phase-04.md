# Phase 04: WebSocket PTY Bridge & Files API

## Overview
Bridge browser terminals to tmux via `node-pty` (`tmux attach`) over `/ws/sessions/:id` with binary data frames and JSON control frames, and add the per-session file browser API (list, upload, download), all confined to `/workspace`.

## Prerequisites
- Phase 03 completed.

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `server/src/ws.ts` | `/ws/sessions/:id` PTY bridge |
| Create | `server/src/files.ts` | `/api/sessions/:id/files*` routes |
| Modify | `server/src/index.ts` | Register `ws` and `files` routes, `@fastify/multipart` |
| Create | `server/test/ws.test.ts` | Bridge integration test with `ws` client |
| Create | `server/test/files.test.ts` | Files API tests incl. traversal/symlink |
| Modify | `server/src/activity.ts` | Accept `touch(id)` from bridge |

## Steps

### Step 1: PTY bridge (`ws.ts`)
**Goal**: one node-pty per WebSocket, attached to the session's tmux session.
**Instructions**:
- Route `GET /ws/sessions/:id` `{ websocket: true }`.
- Pre-checks: `assertWsAllowed` (close 4401 if unauthorized), id format, `tmux.hasSession(id)` (close 4404 `stopped` if not).
- Initial size from query `?cols=&rows=` (clamp 10..500 / 5..200; default 120x40).
- Spawn:
  ```ts
  const { file, args } = tmux.attachArgs(id);
  const pty = nodePty.spawn(file, args, {
    name: 'xterm-256color', cols, rows, cwd: cfg.workspaceRoot,
    env: { ...process.env, TERM: 'xterm-256color', LANG: process.env.LANG ?? 'C.UTF-8' },
  });
  ```
- Data flow:
  - `pty.onData(d)` → `socket.send(Buffer.from(d, 'utf8'), { binary: true })`; `activity.touch(id)`.
  - Backpressure: if `socket.bufferedAmount > 1 MB` → `pty.pause()`; resume when drained (check on interval 50 ms or `send` callback).
  - `socket.on('message', (data, isBinary))`: binary → `pty.write(data.toString('utf8'))`; text → parse `TermClientMsg` (ignore invalid): `resize` → `pty.resize(clamp(cols), clamp(rows))`; `ping` → send `{type:'pong'}`.
  - `pty.onExit` → send `{type:'exit'}` then `socket.close(1000)`. (Happens when the tmux session ends or the client is detached.)
  - `socket.on('close')` → `pty.kill()` (kills only the attach client; tmux session keeps running). Guard against double-kill.
- Keepalive: server pings every 30 s; terminate if no pong.
- Track active bridges in a `Map<id, Set<pty>>` for metrics/shutdown; on app shutdown kill all attach PTYs.

### Step 2: Register multipart + routes (`index.ts`)
**Goal**: wire new modules.
**Instructions**:
- `app.register(multipart, { limits: { fileSize: 512 MB, files: 20 } })` (configurable `UPLOAD_MAX_MB`).
- Register `ws.ts` and `files.ts`.

### Step 3: Files API (`files.ts`)
**Goal**: browse/upload/download within the session's directory tree, never escaping `/workspace`.
**Instructions**:
- Base dir: session `cwd` (from store). `path` query is relative to the session cwd; resolve as `resolveExisting(cfg.workspaceRoot, relative(workspaceRoot, join(cwd, path)))` so the guard is always against the workspace root (user may navigate up to `/workspace`, not beyond). Responses return paths relative to session cwd (may start with `../` up to the root — UI shows breadcrumb).
- `GET /api/sessions/:id/files?path=.` → `DirListing` (dirs first, then files; include size, mtime; `lstat` to mark symlinks; follow symlink for type only if target inside root).
- `POST /api/sessions/:id/files/upload?path=<dir>` multipart:
  - For each part: sanitize filename → `path.basename`, reject empty/`.`/`..`/contains NUL; target = `resolveNew(dir, name)`; if exists and `?overwrite=1` not set → 409 listing conflicts (process all-or-nothing: check before writing).
  - Stream with `pipeline(part.file, fs.createWriteStream(tmp, { flags: 'wx' }))` then `rename(tmp, target)`; if `part.file.truncated` → delete tmp, 413.
  - Return `{ uploaded: string[] }`.
- `GET /api/sessions/:id/files/download?path=<file>` → must be a regular file; headers `Content-Type: application/octet-stream`, `Content-Disposition: attachment; filename*=UTF-8''<encoded>`, `Content-Length`; `reply.send(fs.createReadStream(abs))`.
- All errors map to `ApiError` (`outside_workspace` 403, `not_found` 404, `exists` 409).

### Step 4: Activity touch (`activity.ts`)
**Goal**: sub-second activity when a client is attached.
**Instructions**: implement `touch(id)` storing `Date.now()` and emitting through the same 1/s-per-session throttle as the poller.

## Testing
- `ws.test.ts` (real tmux + mock agy, app listening on ephemeral port, `ws` client with auth cookie from `inject` login):
  - connect → receive binary frames containing `MOCK AGY`;
  - send binary `hello\r` → output echoes `hello`;
  - send `{type:'resize',cols:100,rows:30}` → `tmux display -p -t =agyweb-<id> '#{window_width}x#{window_height}'` eventually `100x30`;
  - close socket → tmux session still alive; reconnect → screen repainted (receives frames again);
  - no cookie → close code 4401; foreign `Origin` → 4401; stopped session → 4404;
  - `ping` → `pong`.
- `files.test.ts`: list cwd; navigate `..` up to workspace root OK, beyond → 403; symlink to `/etc` → 403 on list/download; upload two files → exist with correct content; duplicate without overwrite → 409 and nothing written; oversize (set limit 1 KB in test) → 413 and no tmp left; download returns exact bytes and attachment header; download a directory → 400.

## Checklist
- [x] Step 1 PTY bridge
- [x] Step 2 registration
- [x] Step 3 files API
- [x] Step 4 activity touch
- [x] Tests pass
- [x] Code reviewed

## Implementation Progress
- Created [ws.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/ws.ts) (`createWsBridgeService`) implementing `GET /ws/sessions/:id` over `@fastify/websocket` and `node-pty` (`tmux attach-session -t =agyweb-<id>`):
  - Pre-checks `isWsAllowed` (closes with `4401` on missing auth cookie or CSWSH origin mismatch), session ID format, and `tmux.hasSession(id)` (closes with `4404` `stopped`).
  - Clamps initial/resized `cols` (`10..500`, default `120`) and `rows` (`5..200`, default `40`).
  - Streams binary PTY frames, touches `activity.touch(id)`, pauses/resumes PTY when `socket.bufferedAmount > 1 MB`, handles JSON `resize` / `ping` (`pong`), emits `exit` + `1000` on PTY exit, kills only the attach PTY on WS close (preserving the tmux session), runs 30 s ping/pong keepalive, and tracks active bridges in `Map<string, Set<IPty>>` for `closeAll()` on shutdown.
- Created [files.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/files.ts) (`registerFilesRoutes`) implementing `/api/sessions/:id/files`, `/api/sessions/:id/files/upload`, and `/api/sessions/:id/files/download`, resolving paths relative to session `cwd` while enforcing containment within `workspaceRoot` (`outside_workspace` 403, `not_found` 404, `exists` 409, `invalid_path` 400).
  - Lists directories first with `lstat` symlink handling (follows target for type/metadata only when inside `workspaceRoot`).
  - Uploads stage to temp files and rename atomically (`?overwrite=1` supported, `409` conflict checks leave no files written, `413` oversize cleans up all temp files).
  - Downloads validate regular files (`400` on directories) and stream with `application/octet-stream` and RFC 5987 `Content-Disposition`.
- Updated [auth.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/auth.ts) to export `isWsAllowed` and allow `/ws/sessions/:id` WS upgrade requests past the HTTP `onRequest` hook so `ws.ts` can close unauthorized/cross-origin sockets with close code `4401` (preserving HTTP 401/403 behavior on `/ws/events`).
- Updated [config.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/config.ts) (`uploadMaxMb` from `UPLOAD_MAX_MB`, default `512`) and [index.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/index.ts) (registered `@fastify/multipart`, `files`, and `ws` routes, plus `ws.closeAll()` on close).
- Verified [activity.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/src/activity.ts) already implements throttled `touch(id)` (no changes needed).
- Local macOS fix: `node-pty` prebuilt `spawn-helper` lacked the executable bit because npm install scripts were blocked, causing `posix_spawnp failed`; ran `chmod +x node_modules/node-pty/prebuilds/*/spawn-helper` locally.
- Added [ws.test.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/test/ws.test.ts) and [files.test.ts](file:///Users/binhdang/works/AI/aiagent/tools/agent-duet/server/test/files.test.ts).
- Verified `npm test -w server` (10 files, 62 tests passed), `npm run typecheck`, and `npm run build -w server`.
