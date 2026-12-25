import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SessionMeta } from '@agy-web/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId, SessionStore } from '../src/store.js';

function makeMeta(overrides: Partial<SessionMeta> = {}): SessionMeta {
  const now = new Date().toISOString();
  return {
    id: newId(),
    name: 'test-session',
    cwd: '/workspace/proj',
    mode: 'default',
    view: 'open',
    order: 0,
    createdAt: now,
    lastStartedAt: now,
    ...overrides,
  };
}

describe('SessionStore', () => {
  let tmpDir: string;
  let storeFile: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-store-'));
    storeFile = path.join(tmpDir, 'nested', 'sessions.json');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('generates 10-char lowercase alphanumeric IDs', () => {
    for (let i = 0; i < 50; i++) {
      expect(newId()).toMatch(/^[a-z0-9]{10}$/);
    }
  });

  it('persists create, update, and remove across instances without leaving tmp files', async () => {
    const store1 = new SessionStore(storeFile);
    await store1.load();
    expect(store1.list()).toEqual([]);
    expect(store1.nextOrder()).toBe(0);

    const s1 = makeMeta({ id: 'aaaaaaaaaa', name: 'first', order: store1.nextOrder() });
    await store1.create(s1);
    expect(store1.nextOrder()).toBe(1);

    const s2 = makeMeta({ id: 'bbbbbbbbbb', name: 'second', order: store1.nextOrder() });
    await store1.create(s2);

    await store1.update('aaaaaaaaaa', { name: 'renamed', view: 'detached' });
    await store1.remove('bbbbbbbbbb');

    const store2 = new SessionStore(storeFile);
    await store2.load();
    expect(store2.list()).toHaveLength(1);
    expect(store2.get('aaaaaaaaaa')).toMatchObject({
      id: 'aaaaaaaaaa',
      name: 'renamed',
      view: 'detached',
    });
    expect(store2.get('bbbbbbbbbb')).toBeUndefined();

    const files = await fs.readdir(path.dirname(storeFile));
    expect(files).toEqual(['sessions.json']);
  });

  it('applies concurrent updates without lost writes', async () => {
    const store = new SessionStore(storeFile);
    await store.load();
    const s = makeMeta({ id: 'cccccccccc', name: 'initial', view: 'open', order: 0 });
    await store.create(s);

    await Promise.all([
      store.update('cccccccccc', { name: 'updated-name' }),
      store.update('cccccccccc', { view: 'detached' }),
      store.update('cccccccccc', { order: 42 }),
      store.update('cccccccccc', { conversationId: '12345678-1234-1234-1234-1234567890ab' }),
    ]);

    const reload = new SessionStore(storeFile);
    await reload.load();
    expect(reload.get('cccccccccc')).toMatchObject({
      id: 'cccccccccc',
      name: 'updated-name',
      view: 'detached',
      order: 42,
      conversationId: '12345678-1234-1234-1234-1234567890ab',
    });
  });

  it('quarantines corrupt JSON files and starts empty', async () => {
    await fs.mkdir(path.dirname(storeFile), { recursive: true });
    await fs.writeFile(storeFile, '{not valid json', 'utf8');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const store = new SessionStore(storeFile);
    await store.load();

    expect(store.list()).toEqual([]);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const files = await fs.readdir(path.dirname(storeFile));
    expect(files.some((f) => f.startsWith('sessions.json.corrupt-'))).toBe(true);
    expect(files.includes('sessions.json')).toBe(false);
  });
});
