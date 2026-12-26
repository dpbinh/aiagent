import { describe, expect, it } from 'vitest';
import {
  detectPromptFromPane,
  parseHookEventRecord,
  reduceHookEvent,
  toPublicWorkState,
  type InternalWorkState,
} from '../src/work-state.js';

describe('parseHookEventRecord', () => {
  it('parses valid minimal and full records', () => {
    expect(parseHookEventRecord({ event: 'SessionStart', at: 1000 })).toEqual({
      event: 'SessionStart',
      at: 1000,
    });

    expect(
      parseHookEventRecord({
        event: 'PreToolUse',
        at: 2000,
        toolName: 'run_command',
        toolCallId: 'call-1',
      }),
    ).toEqual({
      event: 'PreToolUse',
      at: 2000,
      toolName: 'run_command',
      toolCallId: 'call-1',
    });

    expect(
      parseHookEventRecord({
        event: 'Stop',
        at: 3000,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
      }),
    ).toEqual({
      event: 'Stop',
      at: 3000,
      terminationReason: 'NO_TOOL_CALL',
      fullyIdle: true,
    });
  });

  it('returns null for primitives, arrays, null, and invalid fields', () => {
    expect(parseHookEventRecord(null)).toBeNull();
    expect(parseHookEventRecord(undefined)).toBeNull();
    expect(parseHookEventRecord('{"event":"Stop","at":1}')).toBeNull();
    expect(parseHookEventRecord(42)).toBeNull();
    expect(parseHookEventRecord([])).toBeNull();
    expect(parseHookEventRecord({})).toBeNull();
    expect(parseHookEventRecord({ event: 'Unknown', at: 1000 })).toBeNull();
    expect(parseHookEventRecord({ event: 'Stop', at: 0 })).toBeNull();
    expect(parseHookEventRecord({ event: 'Stop', at: -5 })).toBeNull();
    expect(parseHookEventRecord({ event: 'Stop', at: Number.NaN })).toBeNull();
    expect(parseHookEventRecord({ event: 'Stop', at: Number.POSITIVE_INFINITY })).toBeNull();
    expect(parseHookEventRecord({ event: 'Stop', at: '1000' })).toBeNull();
    expect(parseHookEventRecord({ event: 'PreToolUse', at: 1000, toolName: 123 })).toBeNull();
    expect(parseHookEventRecord({ event: 'PreToolUse', at: 1000, toolCallId: false })).toBeNull();
    expect(parseHookEventRecord({ event: 'Stop', at: 1000, terminationReason: {} })).toBeNull();
    expect(parseHookEventRecord({ event: 'Stop', at: 1000, fullyIdle: 'true' })).toBeNull();
  });
});

describe('toPublicWorkState', () => {
  it('maps undefined to undefined and tool_pending to working', () => {
    expect(toPublicWorkState(undefined)).toBeUndefined();
    expect(
      toPublicWorkState({ state: 'tool_pending', at: 123, toolName: 'run_command' }),
    ).toEqual({ workState: 'working', at: 123 });
    expect(toPublicWorkState({ state: 'waiting', at: 456 })).toEqual({
      workState: 'waiting',
      at: 456,
    });
    expect(toPublicWorkState({ state: 'done', at: 789 })).toEqual({
      workState: 'done',
      at: 789,
    });
  });
});

describe('reduceHookEvent', () => {
  it('handles full turn lifecycle with a regular tool call', () => {
    let s: InternalWorkState | undefined;

    s = reduceHookEvent(s, { event: 'SessionStart', at: 100 });
    expect(s).toEqual({ state: 'idle', at: 100 });

    s = reduceHookEvent(s, { event: 'PreInvocation', at: 200 });
    expect(s).toEqual({ state: 'working', at: 200 });

    s = reduceHookEvent(s, {
      event: 'PreToolUse',
      at: 300,
      toolName: 'run_command',
      toolCallId: 'tc-1',
    });
    expect(s).toEqual({
      state: 'tool_pending',
      at: 300,
      toolName: 'run_command',
      toolCallId: 'tc-1',
    });
    expect(toPublicWorkState(s)).toEqual({ workState: 'working', at: 300 });

    s = reduceHookEvent(s, { event: 'PostToolUse', at: 400, toolName: 'run_command' });
    expect(s).toEqual({ state: 'working', at: 400 });

    s = reduceHookEvent(s, { event: 'PostInvocation', at: 500 });
    expect(s).toEqual({ state: 'working', at: 500 });

    s = reduceHookEvent(s, {
      event: 'Stop',
      at: 600,
      terminationReason: 'NO_TOOL_CALL',
      fullyIdle: true,
    });
    expect(s).toEqual({ state: 'done', at: 600 });
  });

  it('transitions ask_question immediately to waiting and back to working on PostToolUse', () => {
    let s: InternalWorkState = { state: 'working', at: 100 };

    s = reduceHookEvent(s, {
      event: 'PreToolUse',
      at: 200,
      toolName: 'ask_question',
      toolCallId: 'aq-1',
    });
    expect(s).toEqual({
      state: 'waiting',
      at: 200,
      toolName: 'ask_question',
      toolCallId: 'aq-1',
    });
    expect(toPublicWorkState(s)).toEqual({ workState: 'waiting', at: 200 });

    // PostInvocation must not overwrite waiting
    s = reduceHookEvent(s, { event: 'PostInvocation', at: 250 });
    expect(s).toEqual({
      state: 'waiting',
      at: 200,
      toolName: 'ask_question',
      toolCallId: 'aq-1',
    });

    s = reduceHookEvent(s, { event: 'PostToolUse', at: 300, toolName: 'ask_question' });
    expect(s).toEqual({ state: 'working', at: 300 });
  });

  it('maps Stop termination reasons appropriately and preserves terminal states across PostInvocation', () => {
    const err = reduceHookEvent(
      { state: 'working', at: 100 },
      { event: 'Stop', at: 200, terminationReason: 'ERROR' },
    );
    expect(err).toEqual({ state: 'error', at: 200 });
    expect(reduceHookEvent(err, { event: 'PostInvocation', at: 250 })).toEqual(err);

    const canceled = reduceHookEvent(
      { state: 'working', at: 100 },
      { event: 'Stop', at: 300, terminationReason: 'USER_CANCELED' },
    );
    expect(canceled).toEqual({ state: 'idle', at: 300 });

    const maxInv = reduceHookEvent(
      { state: 'working', at: 100 },
      { event: 'Stop', at: 400, terminationReason: 'MAX_INVOCATIONS' },
    );
    expect(maxInv).toEqual({ state: 'done', at: 400 });
    expect(reduceHookEvent(maxInv, { event: 'PostInvocation', at: 450 })).toEqual(maxInv);
  });

  it('rejects out-of-order events with older timestamps', () => {
    const current: InternalWorkState = { state: 'working', at: 500 };
    expect(reduceHookEvent(current, { event: 'SessionStart', at: 499 })).toBe(current);
    expect(reduceHookEvent(current, { event: 'Stop', at: 100, terminationReason: 'ERROR' })).toBe(
      current,
    );
  });
});

describe('detectPromptFromPane', () => {
  it('detects folder trust prompt screen', () => {
    const pane = [
      '\x1b[1mDo you trust the contents of this project?\x1b[0m',
      '  /workspace/demo',
      '',
      '  > Yes, trust this folder',
      '    No, exit',
      '',
      '\x1b[2m↑/↓ Navigate · enter Confirm\x1b[0m',
    ].join('\n');
    expect(detectPromptFromPane(pane)).toBe(true);
  });

  it('detects ask_question selection screen', () => {
    const pane = [
      '? Which storage format should we use?',
      '  > Atomic JSON files',
      '    SQLite database',
      '',
      '↑/↓ Navigate · enter Select',
    ].join('\n');
    expect(detectPromptFromPane(pane)).toBe(true);
  });

  it('detects permission dialog with navigation/selection hint', () => {
    const pane = [
      'Run command: rm -rf dist',
      '  > Allow once',
      '    Always allow',
      '    Deny',
      'Press enter to confirm, esc to cancel',
    ].join('\n');
    expect(detectPromptFromPane(pane)).toBe(true);

    const ynPane = [
      'Allow writing to /tmp/test.txt? (y/n)',
    ].join('\n');
    expect(detectPromptFromPane(ynPane)).toBe(true);
  });

  it('returns false for idle READY screen, active WORKING spinner, and empty panes', () => {
    expect(detectPromptFromPane('')).toBe(false);

    const readyPane = [
      'Done updating the module.',
      '',
      '────────────────────────────────────────',
      '● READY · Gemini',
      '> ',
    ].join('\n');
    expect(detectPromptFromPane(readyPane)).toBe(false);

    const workingPane = [
      'Analyzing repository structure...',
      '\x1b[33m⚙ WORKING\x1b[0m  Thinking...',
    ].join('\n');
    expect(detectPromptFromPane(workingPane)).toBe(false);

    const textOnlyMention = [
      'We should Allow users to Deny notifications in settings.',
      '● READY',
    ].join('\n');
    expect(detectPromptFromPane(textOnlyMention)).toBe(false);
  });
});
