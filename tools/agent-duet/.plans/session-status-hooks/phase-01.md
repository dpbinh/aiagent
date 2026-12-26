# Phase 01: Shared Protocol & Pure Work-State Machine

## Overview
Extend the shared WebSocket/REST protocol types with `WorkState` and implement the pure, zero-I/O work-state reducer and pane prompt detector on the server.

## Prerequisites
- None.

## Files

| Action | File | Purpose |
|--------|------|---------|
| Modify | `shared/src/protocol.ts` | Add `WorkState`, `Session.workState` / `workStateAt`, and `status` `EventMsg` |
| Create | `server/src/work-state.ts` | Pure hook event parser, `reduceHookEvent()`, and `detectPromptFromPane()` |
| Create | `server/test/work-state.test.ts` | Unit tests covering all state transitions, edge cases, and pane prompt detection |

## Steps

### Step 1: Extend Shared Protocol Types
**Goal**: Define the contract between server and web for work status without introducing runtime imports on the server.
**Instructions**:
1. In `shared/src/protocol.ts`, export:
   ```ts
   export type WorkState = 'idle' | 'working' | 'waiting' | 'done' | 'error';
   ```
2. Extend `Session` with optional fields:
   ```ts
   workState?: WorkState;
   workStateAt?: number; // epoch ms of last workState transition
   ```
3. Extend `EventMsg` union with:
   ```ts
   | { type: 'status'; sessionId: string; workState: WorkState; at: number }
   ```
4. Verify no runtime exports are added to `shared/src/protocol.ts`.

### Step 2: Implement Pure State Machine (`server/src/work-state.ts`)
**Goal**: Keep all hook-to-status transition logic and pane prompt regexes pure and free of filesystem or tmux I/O.
**Instructions**:
1. Import `type { WorkState }` from `@agy-web/shared` (type-only import).
2. Define internal types:
   - `HookEventName = 'SessionStart' | 'PreInvocation' | 'PostInvocation' | 'PreToolUse' | 'PostToolUse' | 'Stop'`
   - `HookEventRecord = { event: HookEventName; at: number; toolName?: string; toolCallId?: string; terminationReason?: string; fullyIdle?: boolean }`
   - `InternalWorkState = { state: WorkState | 'tool_pending'; at: number; toolName?: string; toolCallId?: string }`
3. Implement `parseHookEventRecord(raw: unknown): HookEventRecord | null`:
   - Validate object shape, known `event`, finite positive `at` (epoch ms), optional string fields (`toolName`, `toolCallId`, `terminationReason`), optional boolean `fullyIdle`.
   - Return `null` on malformed input instead of throwing.
4. Implement `toPublicWorkState(internal: InternalWorkState | undefined): { workState: WorkState; at: number } | undefined`:
   - Maps `'tool_pending'` → `'working'`; all other states pass through unchanged.
5. Implement `reduceHookEvent(prev: InternalWorkState | undefined, record: HookEventRecord): InternalWorkState`:
   - Ignore stale/out-of-order events where `prev && record.at < prev.at` (return `prev`).
   - `SessionStart`: `{ state: 'idle', at: record.at }`.
   - `PreInvocation`: `{ state: 'working', at: record.at }`.
   - `PreToolUse`:
     - If `record.toolName === 'ask_question'`: `{ state: 'waiting', at: record.at, toolName: record.toolName, toolCallId: record.toolCallId }`.
     - Otherwise: `{ state: 'tool_pending', at: record.at, toolName: record.toolName, toolCallId: record.toolCallId }`.
   - `PostToolUse`: `{ state: 'working', at: record.at }`.
   - `PostInvocation`: if `prev?.state === 'waiting'` or `prev?.state === 'done'` or `prev?.state === 'error'`, keep `prev`; otherwise `{ state: 'working', at: record.at }`.
   - `Stop`:
     - `terminationReason === 'ERROR'` → `{ state: 'error', at: record.at }`.
     - `terminationReason === 'USER_CANCELED'` → `{ state: 'idle', at: record.at }`.
     - All other reasons (`NO_TOOL_CALL`, `MAX_INVOCATIONS`, etc.) → `{ state: 'done', at: record.at }`.
6. Implement `detectPromptFromPane(paneText: string): boolean`:
   - Strip ANSI escape sequences and inspect the bottom ~15 non-empty lines.
   - Match known Antigravity interactive prompt footers/headers:
     - Navigation footer: `/↑\/↓\s+Navigate\s*·\s*enter\s+(Confirm|Select|Submit)/i`
     - Folder trust header: `/Do you trust the contents of this project\?/i`
     - Permission prompt patterns: `/\b(Allow|Deny|Always allow)\b/i` paired with interactive navigation/selection hint (`enter` or `esc` or `y/n`).
   - Return `false` if the pane shows `● READY` or `⚙ WORKING` without a prompt footer.

### Step 3: Write Pure Unit Tests
**Goal**: Lock down every transition and prompt-detection case before wiring I/O.
**Instructions**:
1. Create `server/test/work-state.test.ts`:
   - Test `parseHookEventRecord` with valid records, missing/invalid fields, non-JSON/primitives.
   - Test `reduceHookEvent` across full turn lifecycle: `SessionStart` → `PreInvocation` → `PreToolUse(run_command)` (`tool_pending` → public `working`) → `PostToolUse` (`working`) → `PostInvocation` → `Stop(NO_TOOL_CALL)` (`done`).
   - Test `PreToolUse(ask_question)` → immediate `waiting` → `PostToolUse` → `working`.
   - Test `Stop(ERROR)` → `error` and `Stop(USER_CANCELED)` → `idle`.
   - Test out-of-order timestamp rejection (`record.at < prev.at`).
   - Test `detectPromptFromPane` against real captured `agy` outputs: folder-trust screen, `ask_question` screen, permission dialog, `● READY` idle screen, and `⚙ WORKING` active spinner screen.

## Testing
- Run `npm test --workspace=server -- test/work-state.test.ts`
- Run `npm run typecheck` and `node scripts/check-no-shared-runtime-import.mjs`

## Checklist
- [x] `shared/src/protocol.ts` updated with `WorkState` and `EventMsg`
- [x] `server/src/work-state.ts` implemented (pure, type-only shared import)
- [x] `server/test/work-state.test.ts` passes
- [x] Typecheck and shared-import check pass

## Implementation Progress
- **2026-12-26T16:36:18Z** — Step 1 completed: Updated `shared/src/protocol.ts` with `WorkState` type, optional `Session.workState` / `Session.workStateAt` fields, and `status` variant on `EventMsg`.
- **2026-12-26T16:36:18Z** — Step 2 completed: Created `server/src/work-state.ts` with type-only `@agy-web/shared` import, `parseHookEventRecord()`, `toPublicWorkState()`, `reduceHookEvent()`, and `detectPromptFromPane()`.
- **2026-12-26T16:36:18Z** — Step 3 completed: Created `server/test/work-state.test.ts` covering parser validation, full turn lifecycle, `ask_question` waiting transition, `Stop` termination reasons, out-of-order rejection, and pane prompt detection (11/11 tests passing).
- **Files created**:
  - `server/src/work-state.ts`
  - `server/test/work-state.test.ts`
- **Files modified**:
  - `shared/src/protocol.ts`
- **Decisions**:
  - `parseHookEventRecord` rejects records where optional fields (`toolName`, `toolCallId`, `terminationReason`, `fullyIdle`) are present with the wrong type, returning `null`.
  - `detectPromptFromPane` strips ANSI CSI/OSC/single-char escape sequences and checks the bottom 15 non-empty lines strictly against the interactive prompt patterns (so `● READY` / `⚙ WORKING` or plain prose mentioning Allow/Deny return `false`).
