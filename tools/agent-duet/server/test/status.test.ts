import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { WorkState } from '@agy-web/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkStatusService, type WorkStatusService } from '../src/status.js';
import { waitFor } from './helpers.js';

interface ChangeEvent {
  sessionId: string;
  workState: WorkState;
  at: number;
}

const SESS_1 = 'aaaaaaaa01';
const SESS_2 = 'bbbbbbbb02';

async function writeEvent(
  eventsDir: string,
  sessionId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const target = path.join(eventsDir, `${sessionId}.json`);
  const tmp = path.join(eventsDir, `${sessionId}.${process.pid}.${Math.random()}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(payload), 'utf8');
  await fs.rename(tmp, target);
}

describe('WorkStatusService', () => {
  let eventsDir: string;
  let currentNow: number;
  let changes: ChangeEvent[];
  let capturePane: ReturnType<typeof vi.fn<(id: string, lines?: number) => Promise<string | null>>>;
  let service: WorkStatusService;

  beforeEach(async () => {
    eventsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-status-test-'));
    currentNow = 1_700_000_000_000;
    changes = [];
    capturePane = vi.fn(async () => null);
    service = createWorkStatusService({
      eventsDir,
      capturePane,
      onChange: (sessionId, workState, at) => {
        changes.push({ sessionId, workState, at });
      },
      now: () => currentNow,
      toolPendingIdleMs: 1500,
    });
  });

  afterEach(async () => {
    service.stop();
    await fs.rm(eventsDir, { recursive: true, force: true });
  });

  it('triggers onChange via fs.watch within 200ms when a hook file is written', async () => {
    service.start();
    const t0 = currentNow;
    await writeEvent(eventsDir, SESS_1, { event: 'PreInvocation', at: t0 });

    await waitFor(() => changes.length === 1, { timeoutMs: 200, intervalMs: 10 });
    expect(changes).toEqual([
      { sessionId: SESS_1, workState: 'working', at: t0 },
    ]);
    expect(service.get(SESS_1)).toEqual({ workState: 'working', at: t0 });
  });

  it('emits waiting immediately for PreToolUse(ask_question) without calling capturePane', async () => {
    service.start();
    const t0 = currentNow;
    await writeEvent(eventsDir, SESS_1, {
      event: 'PreToolUse',
      toolName: 'ask_question',
      at: t0,
    });

    await waitFor(() => changes.length === 1, { timeoutMs: 200, intervalMs: 10 });
    expect(changes).toEqual([
      { sessionId: SESS_1, workState: 'waiting', at: t0 },
    ]);

    currentNow += 5000;
    await service.reconcile(new Set([SESS_1]), new Map([[SESS_1, t0]]));
    expect(capturePane).not.toHaveBeenCalled();
  });

  it('confirms tool_pending prompt after 1500ms idle and stays working if no prompt', async () => {
    const t0 = currentNow;
    await writeEvent(eventsDir, SESS_1, {
      event: 'PreToolUse',
      toolName: 'run_command',
      at: t0,
    });

    // Initial reconcile reads tool_pending -> emits working, does not capture before idle threshold
    await service.reconcile(new Set([SESS_1]), new Map([[SESS_1, t0]]));
    expect(changes).toEqual([
      { sessionId: SESS_1, workState: 'working', at: t0 },
    ]);
    expect(capturePane).not.toHaveBeenCalled();

    // Still running command (no prompt in pane)
    capturePane.mockResolvedValueOnce('npm test\nRunning test suite...\n');
    currentNow = t0 + 1500;
    await service.reconcile(new Set([SESS_1]), new Map([[SESS_1, t0]]));
    expect(capturePane).toHaveBeenCalledTimes(1);
    expect(service.get(SESS_1)).toEqual({ workState: 'working', at: t0 });
    expect(changes).toHaveLength(1);

    // Now permission prompt appears after throttle window
    capturePane.mockResolvedValueOnce(
      'Allow command `rm -rf dist`?\n> Allow\n  Deny\n↑/↓ Navigate · enter Confirm\n',
    );
    currentNow = t0 + 2600;
    await service.reconcile(new Set([SESS_1]), new Map([[SESS_1, t0]]));
    expect(capturePane).toHaveBeenCalledTimes(2);
    expect(service.get(SESS_1)).toEqual({ workState: 'waiting', at: t0 + 2600 });
    expect(changes[1]).toEqual({
      sessionId: SESS_1,
      workState: 'waiting',
      at: t0 + 2600,
    });
  });

  it('detects pre-SessionStart folder-trust prompt and clears it once dismissed', async () => {
    capturePane.mockResolvedValueOnce(
      'Do you trust the contents of this project?\n> Yes, I trust\n  No, exit\n↑/↓ Navigate · enter Confirm\n',
    );

    await service.reconcile(new Set([SESS_1]), new Map());
    expect(capturePane).toHaveBeenCalledTimes(1);
    expect(service.get(SESS_1)).toEqual({
      workState: 'waiting',
      at: currentNow,
    });
    expect(changes).toEqual([
      { sessionId: SESS_1, workState: 'waiting', at: currentNow },
    ]);

    // Prompt dismissed -> transitions to idle and emits idle
    capturePane.mockResolvedValueOnce('Welcome to Antigravity\n> \n');
    currentNow += 1000;
    await service.reconcile(new Set([SESS_1]), new Map());
    expect(capturePane).toHaveBeenCalledTimes(2);
    expect(service.get(SESS_1)).toEqual({ workState: 'idle', at: currentNow });
    expect(changes[1]).toEqual({
      sessionId: SESS_1,
      workState: 'idle',
      at: currentNow,
    });
  });

  it('rehydrates existing files on startup, prunes dead sessions, and ignores records older than startedAt', async () => {
    const t0 = currentNow;
    await writeEvent(eventsDir, SESS_1, {
      event: 'Stop',
      terminationReason: 'NO_TOOL_CALL',
      at: t0,
    });
    await writeEvent(eventsDir, SESS_2, {
      event: 'PreInvocation',
      at: t0,
    });

    // Only SESS_1 is live; SESS_2 should be pruned (file deleted)
    await service.reconcile(
      new Set([SESS_1]),
      new Map([[SESS_1, t0]]),
      new Map([[SESS_1, t0 - 1000]]),
    );

    expect(service.get(SESS_1)).toEqual({ workState: 'done', at: t0 });
    expect(service.get(SESS_2)).toBeUndefined();
    const entries = await fs.readdir(eventsDir);
    expect(entries).toEqual([`${SESS_1}.json`]);

    // New service instance with newer startedAt ignores stale file
    const freshChanges: ChangeEvent[] = [];
    const freshService = createWorkStatusService({
      eventsDir,
      capturePane,
      onChange: (sessionId, workState, at) => {
        freshChanges.push({ sessionId, workState, at });
      },
      now: () => currentNow,
    });
    await freshService.reconcile(
      new Set([SESS_1]),
      new Map([[SESS_1, t0 + 5000]]),
      new Map([[SESS_1, t0 + 5000]]),
    );
    expect(freshService.get(SESS_1)).toBeUndefined();
    expect(freshChanges).toEqual([]);
    freshService.stop();
  });

  it('continues reconciling remaining sessions when capturePane throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    capturePane
      .mockRejectedValueOnce(new Error('tmux gone'))
      .mockResolvedValueOnce(
        'Do you trust the contents of this project?\n> Yes, I trust\n  No, exit\n↑/↓ Navigate · enter Confirm\n',
      );

    await service.reconcile(new Set([SESS_1, SESS_2]), new Map());

    expect(capturePane).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(service.get(SESS_1)).toBeUndefined();
    expect(service.get(SESS_2)).toEqual({ workState: 'waiting', at: currentNow });
    expect(changes).toEqual([
      { sessionId: SESS_2, workState: 'waiting', at: currentNow },
    ]);
    warnSpy.mockRestore();
  });

  it('cancels debounced/in-flight updates and unlinks file on clearSession', async () => {
    service.start();
    const t0 = currentNow;
    await writeEvent(eventsDir, SESS_1, { event: 'PreInvocation', at: t0 });

    // Clear immediately before the 30ms fs.watch debounce fires
    await service.clearSession(SESS_1);

    await new Promise((r) => setTimeout(r, 80));
    expect(service.get(SESS_1)).toBeUndefined();
    expect(changes).toEqual([]);
    await expect(fs.access(path.join(eventsDir, `${SESS_1}.json`))).rejects.toThrow();

    // Also cancels an in-flight capturePane started by reconcile
    let resolveCapture: (val: string | null) => void = () => {};
    capturePane.mockImplementationOnce(
      () => new Promise<string | null>((resolve) => { resolveCapture = resolve; }),
    );
    const reconcilePromise = service.reconcile(new Set([SESS_1]), new Map());
    await waitFor(() => capturePane.mock.calls.length === 1, { timeoutMs: 200, intervalMs: 5 });

    await service.clearSession(SESS_1);
    resolveCapture(
      'Do you trust the contents of this project?\n> Yes, I trust\n↑/↓ Navigate · enter Confirm\n',
    );
    await reconcilePromise;

    expect(service.get(SESS_1)).toBeUndefined();
    expect(changes).toEqual([]);
  });

  it('ignores malformed JSON event files cleanly', async () => {
    await fs.writeFile(path.join(eventsDir, `${SESS_1}.json`), '{broken json', 'utf8');

    await service.reconcile(new Set([SESS_1]), new Map());

    expect(service.get(SESS_1)).toBeUndefined();
    expect(changes).toEqual([]);
  });
});
