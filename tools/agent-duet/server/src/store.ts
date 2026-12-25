import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SessionMeta } from '@agy-web/shared';
import { isValidSessionId, SESSION_ID_LENGTH } from './ids.js';

interface StoreFile {
  version: 1;
  sessions: SessionMeta[];
}

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MAX_UNBIASED_BYTE = 252; // 36 * 7

export function newId(): string {
  let id = '';
  while (id.length < SESSION_ID_LENGTH) {
    const buf = crypto.randomBytes(16);
    for (const byte of buf) {
      if (byte < MAX_UNBIASED_BYTE) {
        id += ID_ALPHABET[byte % ID_ALPHABET.length];
        if (id.length === SESSION_ID_LENGTH) break;
      }
    }
  }
  if (!isValidSessionId(id)) {
    throw new Error(`Generated invalid session id: ${id}`);
  }
  return id;
}

export class SessionStore {
  private sessions: SessionMeta[] = [];
  private queue: Promise<void> = Promise.resolve();
  private tmpCounter = 0;

  constructor(private readonly filePath: string) {}

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async load(): Promise<void> {
    return this.enqueue(async () => {
      let raw: string;
      try {
        raw = await fs.readFile(this.filePath, 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          this.sessions = [];
          return;
        }
        throw err;
      }

      try {
        const parsed = JSON.parse(raw) as Partial<StoreFile>;
        if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.sessions)) {
          throw new Error('Invalid store schema');
        }
        this.sessions = parsed.sessions.map((s) => ({ ...s }));
      } catch (err) {
        const backupPath = `${this.filePath}.corrupt-${Date.now()}`;
        console.warn(
          `[store] Corrupt metadata file ${this.filePath}; moving to ${backupPath}:`,
          err instanceof Error ? err.message : err,
        );
        await fs.rename(this.filePath, backupPath).catch(() => {});
        this.sessions = [];
      }
    });
  }

  list(): SessionMeta[] {
    return [...this.sessions]
      .sort((a, b) => a.order - b.order)
      .map((s) => ({ ...s }));
  }

  get(id: string): SessionMeta | undefined {
    const found = this.sessions.find((s) => s.id === id);
    return found ? { ...found } : undefined;
  }

  nextOrder(): number {
    return this.sessions.reduce((max, s) => Math.max(max, s.order), -1) + 1;
  }

  async create(meta: SessionMeta): Promise<SessionMeta> {
    return this.enqueue(async () => {
      if (!isValidSessionId(meta.id)) {
        throw new Error(`Invalid session id: ${meta.id}`);
      }
      if (this.sessions.some((s) => s.id === meta.id)) {
        throw new Error(`Session already exists: ${meta.id}`);
      }
      const next = [...this.sessions, { ...meta }];
      await this.writeAtomically(next);
      this.sessions = next;
      return { ...meta };
    });
  }

  async update(
    id: string,
    patch: Partial<Omit<SessionMeta, 'id' | 'createdAt'>>,
  ): Promise<SessionMeta | undefined> {
    return this.enqueue(async () => {
      const idx = this.sessions.findIndex((s) => s.id === id);
      if (idx === -1) return undefined;

      const existing = this.sessions[idx]!;
      const updated: SessionMeta = {
        ...existing,
        ...patch,
        id: existing.id,
        createdAt: existing.createdAt,
      };
      const next = [...this.sessions];
      next[idx] = updated;
      await this.writeAtomically(next);
      this.sessions = next;
      return { ...updated };
    });
  }

  async remove(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      const next = this.sessions.filter((s) => s.id !== id);
      if (next.length === this.sessions.length) return false;
      await this.writeAtomically(next);
      this.sessions = next;
      return true;
    });
  }

  private async writeAtomically(sessions: SessionMeta[]): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp-${process.pid}-${++this.tmpCounter}`;
    const payload = JSON.stringify({ version: 1, sessions }, null, 2) + '\n';

    let handle: fs.FileHandle | undefined;
    try {
      handle = await fs.open(tmpPath, 'w', 0o600);
      await handle.writeFile(payload, 'utf8');
      await handle.sync();
      await handle.close();
      handle = undefined;
      await fs.rename(tmpPath, this.filePath);
    } catch (err) {
      if (handle) {
        await handle.close().catch(() => {});
      }
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }
}
