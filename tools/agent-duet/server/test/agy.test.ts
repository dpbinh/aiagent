import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgyConversation } from '@agy-web/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAgyArgs,
  buildLaunchCommand,
  createAgyClient,
  detectNewConversationWith,
  parseConversations,
  parseModels,
} from '../src/agy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const MOCK_AGY = path.join(FIXTURES_DIR, 'mock-agy.sh');

function makeConv(id: string, modified = '2026-12-26 02:17'): AgyConversation {
  return {
    id,
    size: '1.0 MB',
    modified,
    status: 'idle',
    title: 'Test conversation',
  };
}

describe('agy parsers', () => {
  it('parses real models.txt fixture', async () => {
    const raw = await fs.readFile(path.join(FIXTURES_DIR, 'models.txt'), 'utf8');
    const models = parseModels(raw);

    expect(models.length).toBeGreaterThan(10);
    expect(models[0]).toEqual({
      id: 'gemini-4-neon-high',
      label: 'Gemini Neon (High)',
    });
    expect(models).toContainEqual({
      id: 'gemini-helium-medium',
      label: 'Gemini Helium (Medium)',
    });
    expect(models.some((m) => m.id.includes('Fetching'))).toBe(false);
  });

  it('parses real conversations.txt fixture', async () => {
    const raw = await fs.readFile(path.join(FIXTURES_DIR, 'conversations.txt'), 'utf8');
    const convs = parseConversations(raw);

    expect(convs).toHaveLength(8);
    expect(convs[0]).toEqual({
      id: 'f243a74a-d54d-4edd-9f52-6c90de18fd47',
      size: '37.8 MB',
      modified: '2026-07-23 01:04',
      status: 'idle',
      title: 'Review LuckySpin Logic Rules',
    });
    expect(convs[1]).toEqual({
      id: 'ccb88a2c-1149-496f-8e48-22e608abf233',
      size: '9.5 MB',
      modified: '2026-12-26 02:17',
      status: 'idle',
      title: '(untitled)',
    });
  });

  it('strips ANSI escape codes before parsing models and conversations', () => {
    const ansiModels =
      '\x1b[36mFetching available models...\x1b[0m\n\x1b[32mgemini-helium-low\x1b[0m\t\x1b[1mGemini Helium (Low)\x1b[0m\n';
    expect(parseModels(ansiModels)).toEqual([
      { id: 'gemini-helium-low', label: 'Gemini Helium (Low)' },
    ]);

    const ansiConvs = [
      '\x1b[1mID                                    SIZE     MODIFIED          STATUS  TITLE\x1b[0m',
      '\x1b[33mf243a74a-d54d-4edd-9f52-6c90de18fd47\x1b[0m  37.8 MB  2026-07-23 01:04  \x1b[32midle\x1b[0m    ANSI Title',
    ].join('\n');
    expect(parseConversations(ansiConvs)).toEqual([
      {
        id: 'f243a74a-d54d-4edd-9f52-6c90de18fd47',
        size: '37.8 MB',
        modified: '2026-07-23 01:04',
        status: 'idle',
        title: 'ANSI Title',
      },
    ]);
  });

  it('returns [] and warns when conversations header is missing', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = parseConversations(
      'f243a74a-d54d-4edd-9f52-6c90de18fd47  37.8 MB  2026-07-23 01:04  idle    Orphan row\n',
    );
    expect(result).toEqual([]);
    expect(warnSpy).toHaveBeenCalledOnce();
    warnSpy.mockRestore();
  });
});

describe('agy args and launch command', () => {
  it('builds args for every SessionMode', () => {
    expect(buildAgyArgs({ mode: 'default' })).toEqual([]);
    expect(buildAgyArgs({ mode: 'auto' })).toEqual(['--mode', 'auto']);
    expect(buildAgyArgs({ mode: 'plan' })).toEqual(['--mode', 'plan']);
    expect(buildAgyArgs({ mode: 'skip-permissions' })).toEqual([
      '--dangerously-skip-permissions',
    ]);
  });

  it('includes validated model and conversationId', () => {
    expect(
      buildAgyArgs({
        model: 'gemini-4-neon-high',
        mode: 'auto',
        conversationId: 'f243a74a-d54d-4edd-9f52-6c90de18fd47',
      }),
    ).toEqual([
      '--model',
      'gemini-4-neon-high',
      '--mode',
      'auto',
      '-r',
      'f243a74a-d54d-4edd-9f52-6c90de18fd47',
    ]);
  });

  it('rejects invalid model ids and invalid conversation uuids', () => {
    expect(() => buildAgyArgs({ mode: 'default', model: '-x' })).toThrow(/Invalid model/);
    expect(() => buildAgyArgs({ mode: 'default', model: '--danger' })).toThrow(/Invalid model/);
    expect(() => buildAgyArgs({ mode: 'default', model: 'bad model' })).toThrow(/Invalid model/);
    expect(() => buildAgyArgs({ mode: 'default', model: 'a;rm -rf /' })).toThrow(/Invalid model/);
    expect(() => buildAgyArgs({ mode: 'default', model: '' })).toThrow(/Invalid model/);
    expect(() =>
      buildAgyArgs({ mode: 'default', conversationId: 'not-a-uuid' }),
    ).toThrow(/Invalid conversation/);
  });

  it('builds constant bash launch command forwarding args positionally', () => {
    expect(buildLaunchCommand(['--mode', 'plan', '-r', '1234'])).toEqual([
      'bash',
      '-lc',
      '"${AGY_BIN:-agy}" "$@"; exec bash',
      'agy-web',
      '--mode',
      'plan',
      '-r',
      '1234',
    ]);
  });
});

describe('createAgyClient with mock-agy.sh', () => {
  it('lists models with caching and lists conversations sorted by modified desc', async () => {
    const client = createAgyClient({ agyBin: MOCK_AGY });

    const models1 = await client.listModels();
    expect(models1.length).toBeGreaterThan(10);
    // Mutating returned copy does not corrupt cache
    models1[0]!.label = 'mutated';
    const models2 = await client.listModels();
    expect(models2[0]!.label).toBe('Gemini Neon (High)');

    const convs = await client.listConversations();
    expect(convs).toHaveLength(8);
    expect(convs[0]!.modified >= convs[1]!.modified).toBe(true);
    expect(convs[0]!.modified).toBe('2026-12-26 02:17');
    expect(convs[convs.length - 1]!.modified).toBe('2026-07-01 00:34');

    const snapshot = await client.snapshotConversationIds();
    expect(snapshot.size).toBe(8);
    expect(snapshot.has('f243a74a-d54d-4edd-9f52-6c90de18fd47')).toBe(true);
  });

  it('does not cache empty model lists', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-models-cache-'));
    try {
      const marker = path.join(tmpDir, 'called');
      const script = path.join(tmpDir, 'flaky-agy.sh');
      await fs.writeFile(
        script,
        [
          '#!/usr/bin/env bash',
          'if [[ "${1:-}" == "models" ]]; then',
          `  if [[ ! -f "${marker}" ]]; then`,
          `    touch "${marker}"`,
          '    echo "Fetching available models..."',
          '    exit 0',
          '  fi',
          '  printf "gemini-helium-medium\\tGemini Helium (Medium)\\n"',
          '  exit 0',
          'fi',
          'exit 1',
        ].join('\n'),
        { mode: 0o755 },
      );

      const client = createAgyClient({ agyBin: script });
      expect(await client.listModels()).toEqual([]);
      expect(await client.listModels()).toEqual([
        { id: 'gemini-helium-medium', label: 'Gemini Helium (Medium)' },
      ]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('detectNewConversation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves when exactly one new conversation id appears', async () => {
    vi.useFakeTimers();
    const existingId = '00000000-0000-0000-0000-000000000001';
    const newId = '00000000-0000-0000-0000-000000000002';

    let calls = 0;
    const listConversations = vi.fn(async () => {
      calls++;
      if (calls < 2) return [makeConv(existingId)];
      return [makeConv(existingId), makeConv(newId)];
    });

    const promise = detectNewConversationWith(new Set([existingId]), listConversations, {
      intervals: [2000, 3000, 5000],
    });

    await vi.advanceTimersByTimeAsync(2000);
    expect(listConversations).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3000);
    expect(listConversations).toHaveBeenCalledTimes(2);
    await expect(promise).resolves.toBe(newId);
  });

  it('resolves undefined when multiple new ids appear (ambiguous)', async () => {
    vi.useFakeTimers();
    const existingId = '00000000-0000-0000-0000-000000000001';
    const newId1 = '00000000-0000-0000-0000-000000000002';
    const newId2 = '00000000-0000-0000-0000-000000000003';

    const listConversations = vi.fn(async () => [
      makeConv(existingId),
      makeConv(newId1),
      makeConv(newId2),
    ]);

    const promise = detectNewConversationWith(new Set([existingId]), listConversations, {
      intervals: [2000, 3000],
    });

    await vi.advanceTimersByTimeAsync(2000);
    await expect(promise).resolves.toBeUndefined();
    expect(listConversations).toHaveBeenCalledTimes(1);
  });

  it('resolves undefined on timeout when no new id appears', async () => {
    vi.useFakeTimers();
    const existingId = '00000000-0000-0000-0000-000000000001';
    const listConversations = vi.fn(async () => [makeConv(existingId)]);

    const promise = detectNewConversationWith(new Set([existingId]), listConversations, {
      intervals: [2000, 3000],
    });

    await vi.advanceTimersByTimeAsync(5000);
    await expect(promise).resolves.toBeUndefined();
    expect(listConversations).toHaveBeenCalledTimes(2);
  });

  it('aborts cleanly via AbortSignal', async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    const listConversations = vi.fn(async () => []);

    const promise = detectNewConversationWith(new Set(), listConversations, {
      intervals: [2000, 3000],
      signal: ac.signal,
    });

    await vi.advanceTimersByTimeAsync(500);
    ac.abort();

    await expect(promise).resolves.toBeUndefined();
    expect(listConversations).not.toHaveBeenCalled();
  });

  it('polls concurrently without blocking on other detectors and claims distinct ids per client', async () => {
    vi.useFakeTimers();
    const client = createAgyClient({ agyBin: MOCK_AGY });
    const idA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const idB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    const listSlow = vi.fn(async () => [makeConv(idA), makeConv(idB)]);
    const listFast = vi.fn(async () => [makeConv(idA)]);

    const slowPromise = client.detectNewConversation(new Set(), {
      intervals: [5000],
      listConversations: listSlow,
    });
    const fastPromise = client.detectNewConversation(new Set(), {
      intervals: [100],
      listConversations: listFast,
    });

    // Fast detector resolves at 100ms without waiting 5000ms for slow detector
    await vi.advanceTimersByTimeAsync(100);
    await expect(fastPromise).resolves.toBe(idA);
    expect(listSlow).not.toHaveBeenCalled();

    // Slow detector claims the remaining unclaimed id at 5000ms
    await vi.advanceTimersByTimeAsync(4900);
    await expect(slowPromise).resolves.toBe(idB);
  });

  it('isolates coordinator state per AgyClient instance', async () => {
    vi.useFakeTimers();
    const client1 = createAgyClient({ agyBin: MOCK_AGY });
    const client2 = createAgyClient({ agyBin: MOCK_AGY });
    const idA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

    const p1 = client1.detectNewConversation(new Set(), {
      intervals: [100],
      listConversations: async () => [makeConv(idA)],
    });
    const p2 = client2.detectNewConversation(new Set(), {
      intervals: [100],
      listConversations: async () => [makeConv(idA)],
    });

    await vi.advanceTimersByTimeAsync(100);
    await expect(p1).resolves.toBe(idA);
    await expect(p2).resolves.toBe(idA);
  });
});
