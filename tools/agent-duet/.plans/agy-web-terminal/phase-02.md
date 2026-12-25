# Phase 02: tmux & agy Wrappers

## Overview
Safe `execFile`-based wrappers around tmux (dedicated socket) and the `agy` CLI (models, conversations, launch-args builder, conversation-ID detector), verified with real tmux and a mock `agy` script.

## Prerequisites
- Phase 01 completed.
- tmux installed on the dev machine (`brew install tmux` — ask user first). Integration tests `skipIf(!hasTmux)`.

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `server/src/exec.ts` | Promisified `execFile` with timeout, maxBuffer, typed errors |
| Create | `server/src/tmux.ts` | tmux session lifecycle + queries on socket `-L agyweb` |
| Create | `server/src/agy.ts` | `agy` models/conversations parsing, args builder, ID detector |
| Create | `server/test/fixtures/mock-agy.sh` | Fake `agy` for tests (models, conversations, interactive loop) |
| Create | `server/test/fixtures/conversations.txt`, `models.txt` | Captured real CLI outputs |
| Create | `server/test/agy.test.ts` | Parser + args builder + detector unit tests |
| Create | `server/test/tmux.test.ts` | Real tmux integration tests |

## Steps

### Step 1: `exec.ts`
**Goal**: one hardened way to run subprocesses.
**Instructions**:
- `run(bin, args, { cwd?, env?, timeoutMs = 15000, input? }) => Promise<{ stdout, stderr }>` using `child_process.execFile` (never `shell: true`), `maxBuffer: 16 MB`, `killSignal: 'SIGKILL'` on timeout.
- Throw `ExecError { code, stderr, timedOut }`.

### Step 2: `tmux.ts`
**Goal**: all tmux interaction isolated behind a small API.
**Instructions**:
- `const base = ['-L', cfg.tmuxSocket, '-f', cfg.tmuxConf]`. Session name `agyweb-<id>`; targets always `=agyweb-<id>` (exact match).
- Functions:
  - `newSession(id, cwd, command: string[], env: Record<string,string>)` →
    `tmux ...base new-session -d -s agyweb-<id> -c <cwd> -x 200 -y 50 -e KEY=VAL... -- <command...>`.
  - `hasSession(id): Promise<boolean>` (`has-session -t =name`, exit code).
  - `listSessions(): Promise<string[]>` ids from `list-sessions -F '#{session_name}'`, filter `agyweb-` prefix; treat "no server running" / "error connecting" as `[]`.
  - `killSession(id)` (ignore "can't find session").
  - `activity(): Promise<Map<id, epochMs>>` from `list-windows -a -F '#{session_name} #{window_activity}'` (seconds → ms).
  - `attachArgs(id): { file: 'tmux', args: [...base, 'attach-session', '-t', '=agyweb-<id>'] }` for node-pty (used in Phase 04).
- Ensure the tmux server picks up config: the first `new-session` with `-f` loads it; document that changing tmux.conf requires `tmux -L agyweb kill-server`.

### Step 3: `agy.ts` — parsers
**Goal**: robust parsing of CLI table output.
**Instructions**:
- `parseModels(stdout): AgyModel[]` — split lines; skip lines without `\t`; `id = before tab`, `label = after tab`, trimmed. Skip `Fetching available models...`.
- `parseConversations(stdout): AgyConversation[]` — find header line matching `/^ID\s+SIZE\s+MODIFIED\s+STATUS\s+TITLE/`; for following lines apply regex
  `/^([0-9a-f-]{36})\s+(\S+\s\S+)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+(\S+)\s+(.*)$/`. Return [] if header missing (log warn).
- `listModels()` runs `agy models` (timeout 30s), cached in memory 10 min. `listConversations()` runs `agy conversations list` (timeout 30s), no cache (or 5s cache), sorted by `modified` desc.
- Both pass `env` with `HOME`, `PATH` and strip ANSI (`/\x1b\[[0-9;]*m/g`) before parsing.

### Step 4: `agy.ts` — launch args + command
**Goal**: deterministic, injection-safe launch command.
**Instructions**:
- `buildAgyArgs({ model, mode, conversationId }): string[]`:
  - `model` → `['--model', model]` (validate `/^[A-Za-z0-9._:-]{1,80}$/`).
  - mode: `auto` → `['--mode','auto']`; `plan` → `['--mode','plan']`; `skip-permissions` → `['--dangerously-skip-permissions']`; `default` → none.
  - `conversationId` (validate uuid regex) → `['-r', id]`.
- `buildLaunchCommand(args): string[]` = `['bash', '-lc', 'agy "$@"; exec bash', 'agy-web', ...args]` (use `cfg.agyBin` instead of literal `agy` when set — pass it as `$AGY_BIN` env var and use `"$AGY_BIN" "$@"` so the script stays constant).

### Step 5: Conversation ID detector
**Goal**: best-effort mapping session → new conversation UUID.
**Instructions**:
- `snapshotConversationIds(): Promise<Set<string>>`.
- `detectNewConversation(before: Set<string>, { intervals = [2000, 3000, 5000, 5000, 10000, ...] up to 120 s, signal }): Promise<string | undefined>` — poll `listConversations()`, compute `new = ids − before`; resolve when exactly one new id; if >1 new ids appear, resolve `undefined` (ambiguous); abort via `AbortSignal` (session killed).
- A module-level mutex (promise chain) serializes detection windows so two sessions created simultaneously don't steal each other's IDs: the next session's `before` snapshot is taken after the previous detection finishes **or** includes the previous session's found ID. Simplest: queue `create` → snapshot → launch → detect, one at a time for the detect phase only (launch itself is not blocked).
- Skip detection when `conversationId` was provided (resume).

## Testing
- `agy.test.ts`: parse real fixtures (`conversations.txt` from the local `agy conversations list` capture, `models.txt`), header-missing case, ANSI stripping; `buildAgyArgs` for each mode, invalid model/uuid rejected; detector with stubbed `listConversations` (one new id → found; two → undefined; none → timeout undefined; abort works) using fake timers.
- `tmux.test.ts` (real tmux, unique socket `agyweb-test-<pid>`, tmp cwd): `newSession` running `mock-agy.sh` → `hasSession` true → `listSessions` contains id → `activity()` has an entry → `killSession` → `hasSession` false. Verify agy-exit-to-bash: mock-agy exits immediately; session still alive afterwards (`exec bash`), `tmux capture-pane -p` shows a bash prompt. Teardown: `kill-server` on the test socket.
- `mock-agy.sh`: `models` → prints models fixture; `conversations list` → prints fixture; otherwise prints `MOCK AGY $*` and `read` loop echoing input, exits on `exit`.

## Checklist
- [x] Step 1 exec helper
- [x] Step 2 tmux wrapper
- [x] Step 3 parsers
- [x] Step 4 launch args/command
- [x] Step 5 conversation detector
- [x] Tests pass (integration skipped only if tmux missing)
- [x] Code reviewed

## Implementation Progress
- Created `server/src/exec.ts` with `run()` (`execFile` with `shell: false`, 16 MB `maxBuffer`, `SIGKILL` timeout, stdin support) and typed `ExecError`.
- Created `server/src/tmux.ts` with `createTmux()` isolating `-L <tmuxSocket> -f <tmuxConf>` commands (`newSession`, `hasSession`, `listSessions`, `killSession`, `activity`, `attachArgs`, `killServer`) using exact `=agyweb-<id>` targets.
- Created `server/src/agy.ts` with `parseModels`, `parseConversations`, `buildAgyArgs`, `buildLaunchCommand`, `detectNewConversationWith` (serialized detection queue + `AbortSignal` support), and `createAgyClient` (10-min cached `listModels`, sorted `listConversations`, `snapshotConversationIds`, `detectNewConversation`).
- Captured real CLI outputs into `server/test/fixtures/models.txt` and `server/test/fixtures/conversations.txt`, and created executable `server/test/fixtures/mock-agy.sh`.
- Added unit and real tmux integration tests in `server/test/exec.test.ts`, `server/test/agy.test.ts`, and `server/test/tmux.test.ts` (including agy-exit-to-bash fallback and socket cleanup).
- Verified `npm test -w server` (6 files, 43 tests passed, tmux integration executed against tmux 3.8a), `npm run typecheck`, and `npm run build -w server`.
