# Phase 02: Hook Installer & Tmux Capture

## Overview
Build the idempotent, non-destructive Antigravity hook installer (using a zero-dependency Node hook script) and add `capturePane()` to `TmuxClient`.

## Prerequisites
- Phase 01 completed.

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `server/src/hook-installer.ts` | Generates `status-hook.mjs` and safely merges `"agent-duet-status"` into `hooks.json` |
| Modify | `server/src/tmux.ts` | Add `capturePane(id, lines = 30)` to `TmuxClient` |
| Modify | `server/src/config.ts` | Add `hooksJsonPath` and `hookEventsDir` config fields (with env/test overrides) |
| Create | `server/test/hook-installer.test.ts` | Unit tests for hook script execution, non-destructive merge, backup, and error handling |
| Modify | `server/test/tmux.test.ts` | Integration test for `tmux.capturePane()` |

## Steps

### Step 1: Add Hook Paths to `AppConfig`
**Goal**: Make hook file locations configurable and isolated in tests.
**Instructions**:
1. In `server/src/config.ts`, add to `AppConfig`:
   - `hookEventsDir: string` — defaults to `path.join(dataDir, 'hook-events')`
   - `hooksJsonPath: string` — `process.env.AGY_HOOKS_JSON` or `path.join(os.homedir(), '.gemini', 'config', 'hooks.json')`
   - `disableHookInstall: boolean` — `process.env.AGY_DISABLE_HOOK_INSTALL === '1'` (useful for unit tests/CI)
2. Update `ensureDirs(config)` to also `mkdir(..., { recursive: true })` `config.hookEventsDir`.

### Step 2: Implement `server/src/hook-installer.ts`
**Goal**: Automatically install and maintain the `"agent-duet-status"` lifecycle hook without ever overwriting user hooks or relying on Python/jq.
**Instructions**:
1. Define `HOOK_KEY = 'agent-duet-status'` and `buildHookScriptSource(): string` returning an ESM Node script (`status-hook.mjs`):
   - Immediately prints `{}` and exits `0` if `!process.env.AGY_WEB_SESSION_ID` or `!process.env.AGY_WEB_HOOK_DIR` (so `agy` outside `agent-duet` incurs minimal overhead and writes nothing).
   - Validates `AGY_WEB_SESSION_ID` matches `/^[a-zA-Z0-9_-]{1,64}$/` to prevent path traversal.
   - Reads stdin JSON safely (try/catch; on failure prints `{}` and exits `0` so it never blocks `agy`).
   - Extracts `{ event: payload.hookEventName, at: Date.now(), toolName: payload.toolCall?.name, toolCallId: payload.toolCall?.id, terminationReason: payload.terminationReason, fullyIdle: payload.fullyIdle }`.
   - Writes atomically to `${hookDir}/${sessionId}.json` via `${sessionId}.${process.pid}.tmp` + `fs.renameSync`.
   - Prints `{}` to stdout and exits `0`.
2. Implement `ensureHooksInstalled(opts: { dataDir: string; hooksJsonPath: string; nodeBin?: string }): Promise<{ installed: boolean; scriptPath: string }>`:
   - Write script to `path.join(opts.dataDir, 'bin', 'status-hook.mjs')` with mode `0o755` (atomic write via tmp + rename).
   - Construct the command string: `"${nodeBin}" "${scriptPath}"` (shell-quoted safely for paths with spaces, defaulting `nodeBin` to `process.execPath`).
   - Build the `"agent-duet-status"` hook object registering all 6 events:
     - Flat arrays: `SessionStart`, `PreInvocation`, `PostInvocation`, `Stop`
     - Grouped with `matcher: "*"`: `PreToolUse`, `PostToolUse`
     - Timeout: `5` seconds on each handler.
   - Read `opts.hooksJsonPath` if it exists:
     - If missing: start with `{}`.
     - If present and invalid JSON (or not a plain object): log a warning and return `{ installed: false, scriptPath }` — **never overwrite corrupt user config**.
     - If existing `parsed[HOOK_KEY]` already deeply equals the desired entry: return `{ installed: true, scriptPath }` without rewriting.
     - Otherwise: write a one-time backup `${hooksJsonPath}.bak` if not present, merge `parsed[HOOK_KEY] = entry`, and atomically write (`tmp` + `rename`) with 2-space formatting.

### Step 3: Add `capturePane()` to `server/src/tmux.ts`
**Goal**: Allow `WorkStatusService` to inspect the bottom lines of a tmux pane when confirming permission or trust prompts.
**Instructions**:
1. Add `capturePane(id: string, lines?: number): Promise<string | null>` to `TmuxClient`.
2. Implementation runs:
   `tmux ...base capture-pane -p -t =<sessionName>: -S -<lines>` (default `lines = 30`).
3. If `isNoServerError(err)` or `isMissingSessionError(err)`, return `null`. Otherwise return `stdout`.

### Step 4: Write Unit & Integration Tests
**Goal**: Verify hook script behavior, safe JSON merging, and real `capturePane()` output.
**Instructions**:
1. Create `server/test/hook-installer.test.ts`:
   - Installs into empty temp dir, creates `status-hook.mjs` and `hooks.json`.
   - Preserves existing unrelated hook keys in `hooks.json` and is idempotent on second call.
   - Refuses to clobber malformed `hooks.json` (returns `installed: false`).
   - Actually executes generated `status-hook.mjs` via `execFile(process.execPath, [scriptPath])`:
     - With `AGY_WEB_SESSION_ID` unset → outputs `{}`, creates no file.
     - With `AGY_WEB_SESSION_ID=abc` and `PreToolUse` JSON on stdin → outputs `{}` and writes valid JSON to `hook-events/abc.json`.
2. In `server/test/tmux.test.ts`:
   - Add a test spawning a session that prints a known marker line and verifying `tmux.capturePane(id)` returns it, and returns `null` for a missing session.

## Testing
- Run `npm test --workspace=server -- test/hook-installer.test.ts test/tmux.test.ts`
- Run `npm run typecheck`

## Checklist
- [x] `config.ts` exposes `hookEventsDir`, `hooksJsonPath`, `disableHookInstall`
- [x] `hook-installer.ts` generates Node hook script and safely merges `hooks.json`
- [x] `tmux.ts` implements `capturePane()`
- [x] `hook-installer.test.ts` and `tmux.test.ts` pass

## Implementation Progress

- **2026-12-26T16:36Z — Step 1**: Updated `server/src/config.ts` to expose `hookEventsDir`, `hooksJsonPath` (overridable via `AGY_HOOKS_JSON`), and `disableHookInstall` (`AGY_DISABLE_HOOK_INSTALL === '1'`). Updated `ensureDirs()` to also create `config.hookEventsDir`.
- **2026-12-26T16:37Z — Step 2**: Created `server/src/hook-installer.ts` implementing `HOOK_KEY`, `buildHookScriptSource()`, and `ensureHooksInstalled()` with atomic writes (`tmp` + `rename`), POSIX double-quoting for paths with spaces, deep-equality idempotency check, one-time `.bak` backup, and refusal to overwrite malformed/non-object `hooks.json`.
- **2026-12-26T16:37Z — Step 3**: Added `capturePane(id: string, lines = 30): Promise<string | null>` to `TmuxClient` in `server/src/tmux.ts`, returning `null` on no-server/missing-session errors.
- **2026-12-26T16:37Z — Step 4**: Created `server/test/hook-installer.test.ts` (5 tests covering install, non-destructive merge/backup/idempotency, malformed JSON refusal, unset session no-op execution, and atomic event write execution) and added `capturePane()` integration test to `server/test/tmux.test.ts` (6 tests total).
- **Verified**: `npm test --workspace=server -- test/hook-installer.test.ts test/tmux.test.ts` (11/11 passed) and `npm run typecheck` (passed).

### Created Files
- `server/src/hook-installer.ts`
- `server/test/hook-installer.test.ts`

### Modified Files
- `server/src/config.ts`
- `server/src/tmux.ts`
- `server/test/tmux.test.ts`

### Decisions
- Used `env.AGY_HOOKS_JSON` and `env.AGY_DISABLE_HOOK_INSTALL` (the `env` parameter of `loadConfig`) rather than reading `process.env` directly so tests stay isolated.
- Used `isDeepStrictEqual` from `node:util` for idempotent comparison of `hooks.json` entries and `COPYFILE_EXCL` for one-time `.bak` creation.
- Quoted `nodeBin` and `scriptPath` with POSIX double-quote escaping (`"`, `\`, `$`, `` ` ``) to safely handle paths with spaces.
- Hook script creates `hookDir` recursively before writing and cleans up its `.tmp` file on failure, never throwing or blocking `agy`.
