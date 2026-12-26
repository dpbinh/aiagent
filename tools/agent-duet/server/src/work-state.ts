import type { WorkState } from '@agy-web/shared';

export type HookEventName =
  | 'SessionStart'
  | 'PreInvocation'
  | 'PostInvocation'
  | 'PreToolUse'
  | 'PostToolUse'
  | 'Stop';

const HOOK_EVENT_NAMES: ReadonlySet<string> = new Set<HookEventName>([
  'SessionStart',
  'PreInvocation',
  'PostInvocation',
  'PreToolUse',
  'PostToolUse',
  'Stop',
]);

export interface HookEventRecord {
  event: HookEventName;
  at: number;
  toolName?: string;
  toolCallId?: string;
  terminationReason?: string;
  fullyIdle?: boolean;
}

export interface InternalWorkState {
  state: WorkState | 'tool_pending';
  at: number;
  toolName?: string;
  toolCallId?: string;
}

export function parseHookEventRecord(raw: unknown): HookEventRecord | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.event !== 'string' || !HOOK_EVENT_NAMES.has(obj.event)) {
    return null;
  }
  if (typeof obj.at !== 'number' || !Number.isFinite(obj.at) || obj.at <= 0) {
    return null;
  }

  const record: HookEventRecord = {
    event: obj.event as HookEventName,
    at: obj.at,
  };

  if (obj.toolName !== undefined) {
    if (typeof obj.toolName !== 'string') return null;
    record.toolName = obj.toolName;
  }
  if (obj.toolCallId !== undefined) {
    if (typeof obj.toolCallId !== 'string') return null;
    record.toolCallId = obj.toolCallId;
  }
  if (obj.terminationReason !== undefined) {
    if (typeof obj.terminationReason !== 'string') return null;
    record.terminationReason = obj.terminationReason;
  }
  if (obj.fullyIdle !== undefined) {
    if (typeof obj.fullyIdle !== 'boolean') return null;
    record.fullyIdle = obj.fullyIdle;
  }

  return record;
}

export function toPublicWorkState(
  internal: InternalWorkState | undefined,
): { workState: WorkState; at: number } | undefined {
  if (!internal) return undefined;
  return {
    workState: internal.state === 'tool_pending' ? 'working' : internal.state,
    at: internal.at,
  };
}

export function reduceHookEvent(
  prev: InternalWorkState | undefined,
  record: HookEventRecord,
): InternalWorkState {
  if (prev && record.at < prev.at) {
    return prev;
  }

  switch (record.event) {
    case 'SessionStart':
      return { state: 'idle', at: record.at };
    case 'PreInvocation':
      return { state: 'working', at: record.at };
    case 'PreToolUse':
      if (record.toolName === 'ask_question') {
        return {
          state: 'waiting',
          at: record.at,
          toolName: record.toolName,
          toolCallId: record.toolCallId,
        };
      }
      return {
        state: 'tool_pending',
        at: record.at,
        toolName: record.toolName,
        toolCallId: record.toolCallId,
      };
    case 'PostToolUse':
      return { state: 'working', at: record.at };
    case 'PostInvocation':
      if (
        prev?.state === 'waiting' ||
        prev?.state === 'done' ||
        prev?.state === 'error'
      ) {
        return prev;
      }
      return { state: 'working', at: record.at };
    case 'Stop':
      if (record.terminationReason === 'ERROR') {
        return { state: 'error', at: record.at };
      }
      if (record.terminationReason === 'USER_CANCELED') {
        return { state: 'idle', at: record.at };
      }
      return { state: 'done', at: record.at };
  }
}

// Matches CSI, OSC, and other common ANSI escape sequences.
const ANSI_ESCAPE_RE =
  /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

const NAV_FOOTER_RE = /↑\/↓\s+Navigate\s*·\s*enter\s+(Confirm|Select|Submit)/i;
const FOLDER_TRUST_RE = /Do you trust the contents of this project\?/i;
const PERMISSION_ACTION_RE = /\b(Allow|Deny|Always allow)\b/i;
const SELECTION_HINT_RE = /\b(enter|esc)\b|y\/n/i;

export function detectPromptFromPane(paneText: string): boolean {
  const cleaned = paneText.replace(ANSI_ESCAPE_RE, '');
  const nonEmpty = cleaned
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);

  if (nonEmpty.length === 0) return false;

  const tail = nonEmpty.slice(-15).join('\n');

  if (NAV_FOOTER_RE.test(tail)) return true;
  if (FOLDER_TRUST_RE.test(tail)) return true;
  if (PERMISSION_ACTION_RE.test(tail) && SELECTION_HINT_RE.test(tail)) {
    return true;
  }

  return false;
}
