import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DirListing } from '@agy-web/shared';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppConfig, ensureDirs, loadConfig } from '../src/config.js';
import { buildApp } from '../src/index.js';
import { extractSessionCookie } from './helpers.js';

function buildMultipartPayload(
  files: Array<{ name?: string; filename: string; content: Buffer | string }>,
): { body: Buffer; contentType: string } {
  const boundary = '----AgyWebTestBoundary7MA4YWxkTrZu0gW';
  const chunks: Buffer[] = [];

  for (const file of files) {
    const fieldName = file.name ?? 'files';
    const header =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${file.filename}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`;
    chunks.push(Buffer.from(header, 'utf8'));
    chunks.push(Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content, 'utf8'));
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('files API', () => {
  const password = 'files-test-password';
  const sessionId = 'files00001';
  let tmpDir: string;
  let workspaceRoot: string;
  let outsideDir: string;
  let sessionCwd: string;
  let dataDir: string;
  let cfg: AppConfig;
  let app: FastifyInstance;
  let authCookie: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-files-test-'));
    workspaceRoot = path.join(tmpDir, 'workspace');
    outsideDir = path.join(tmpDir, 'outside');
    dataDir = path.join(tmpDir, 'data');

    const passwordHash = await bcrypt.hash(password, 8);
    cfg = loadConfig({
      NODE_ENV: 'development',
      WORKSPACE_ROOT: workspaceRoot,
      DATA_DIR: dataDir,
      APP_PASSWORD_HASH: passwordHash,
      SESSION_SECRET: 'e'.repeat(64),
      COOKIE_SECURE: 'false',
      TMUX_SOCKET: `agyweb-files-test-${process.pid}`,
    });
    await ensureDirs(cfg);
    await fs.mkdir(outsideDir, { recursive: true });
    await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'top-secret');

    app = await buildApp(cfg, {
      logger: false,
      uploadMaxBytes: 1024,
    });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password },
    });
    expect(loginRes.statusCode).toBe(204);
    authCookie = extractSessionCookie(loginRes.headers);
  });

  afterAll(async () => {
    await app?.close();
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    for (const s of app.ctx.store.list()) {
      await app.ctx.store.remove(s.id);
    }
    const entries = await fs.readdir(workspaceRoot);
    await Promise.all(
      entries.map((entry) => fs.rm(path.join(workspaceRoot, entry), { recursive: true, force: true })),
    );

    const rawCwd = path.join(workspaceRoot, 'project');
    await fs.mkdir(rawCwd, { recursive: true });
    sessionCwd = await fs.realpath(rawCwd);

    const now = new Date().toISOString();
    await app.ctx.store.create({
      id: sessionId,
      name: 'Files Session',
      cwd: sessionCwd,
      mode: 'default',
      view: 'open',
      order: 0,
      createdAt: now,
      lastStartedAt: now,
    });
  });

  it('lists session cwd (dirs first) and allows navigating up to workspace root, rejecting beyond with 403', async () => {
    await fs.mkdir(path.join(sessionCwd, 'z-dir'));
    await fs.mkdir(path.join(sessionCwd, 'a-dir'));
    await fs.writeFile(path.join(sessionCwd, 'b-file.txt'), 'hello');
    await fs.writeFile(path.join(workspaceRoot, 'root-note.txt'), 'root');

    const cwdRes = await app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/files?path=.`,
      headers: { cookie: authCookie },
    });
    expect(cwdRes.statusCode).toBe(200);
    const cwdBody = cwdRes.json() as DirListing;
    expect(cwdBody.path).toBe('');
    expect(cwdBody.atRoot).toBe(false);
    expect(cwdBody.entries.map((e) => [e.name, e.type])).toEqual([
      ['a-dir', 'dir'],
      ['z-dir', 'dir'],
      ['b-file.txt', 'file'],
    ]);

    const upRes = await app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/files?path=..`,
      headers: { cookie: authCookie },
    });
    expect(upRes.statusCode).toBe(200);
    const upBody = upRes.json() as DirListing;
    expect(upBody.path).toBe('..');
    expect(upBody.atRoot).toBe(true);
    expect(upBody.entries.map((e) => e.name)).toEqual(['project', 'root-note.txt']);

    const escapeRes = await app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/files?path=../..`,
      headers: { cookie: authCookie },
    });
    expect(escapeRes.statusCode).toBe(403);
    expect(escapeRes.json()).toMatchObject({ error: 'outside_workspace' });

    // Session rooted directly at workspaceRoot reports atRoot=true on path='.'
    await app.ctx.store.create({
      id: 'root000001',
      name: 'Root Session',
      cwd: await fs.realpath(workspaceRoot),
      mode: 'default',
      view: 'open',
      order: 1,
      createdAt: new Date().toISOString(),
      lastStartedAt: new Date().toISOString(),
    });
    const rootSessionRes = await app.inject({
      method: 'GET',
      url: '/api/sessions/root000001/files?path=.',
      headers: { cookie: authCookie },
    });
    expect(rootSessionRes.statusCode).toBe(200);
    expect(rootSessionRes.json()).toMatchObject({ path: '', atRoot: true });
  });

  it('blocks symlinks escaping workspace with 403 on list and download', async () => {
    await fs.symlink(outsideDir, path.join(sessionCwd, 'etc-dir-link'));
    await fs.symlink(path.join(outsideDir, 'secret.txt'), path.join(sessionCwd, 'etc-file-link'));
    await fs.symlink(path.join(sessionCwd, 'inside.txt'), path.join(sessionCwd, 'good-link'));
    await fs.writeFile(path.join(sessionCwd, 'inside.txt'), 'safe-content');

    // Listing cwd still works and marks escaping symlinks without following them
    const listCwd = await app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/files?path=.`,
      headers: { cookie: authCookie },
    });
    expect(listCwd.statusCode).toBe(200);
    const listing = listCwd.json() as DirListing;
    expect(listing.entries.find((e) => e.name === 'etc-dir-link')?.type).toBe('symlink');
    expect(listing.entries.find((e) => e.name === 'good-link')?.type).toBe('file');

    // Attempting to list or download escaping symlinks -> 403
    const listEscape = await app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/files?path=etc-dir-link`,
      headers: { cookie: authCookie },
    });
    expect(listEscape.statusCode).toBe(403);

    const downloadEscape = await app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/files/download?path=etc-file-link`,
      headers: { cookie: authCookie },
    });
    expect(downloadEscape.statusCode).toBe(403);
  });

  it('uploads multiple files, enforces atomic 409 conflict checks, supports overwrite=1, and rejects oversize with 413', async () => {
    const okPayload = buildMultipartPayload([
      { filename: 'one.txt', content: 'first-file' },
      { filename: 'two.bin', content: Buffer.from([0, 1, 2, 3, 4]) },
    ]);

    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/files/upload?path=.`,
      headers: {
        cookie: authCookie,
        'content-type': okPayload.contentType,
      },
      payload: okPayload.body,
    });
    expect(uploadRes.statusCode).toBe(200);
    expect(uploadRes.json()).toEqual({ uploaded: ['one.txt', 'two.bin'] });
    expect(await fs.readFile(path.join(sessionCwd, 'one.txt'), 'utf8')).toBe('first-file');
    expect(await fs.readFile(path.join(sessionCwd, 'two.bin'))).toEqual(
      Buffer.from([0, 1, 2, 3, 4]),
    );

    // Conflict (new.txt + existing one.txt) without overwrite=1 -> 409 and nothing written
    const conflictPayload = buildMultipartPayload([
      { filename: 'new.txt', content: 'should-not-exist' },
      { filename: 'one.txt', content: 'overwrite-attempt' },
    ]);
    const conflictRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/files/upload?path=.`,
      headers: {
        cookie: authCookie,
        'content-type': conflictPayload.contentType,
      },
      payload: conflictPayload.body,
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json()).toMatchObject({
      error: 'exists',
      conflicts: ['one.txt'],
    });
    await expect(fs.stat(path.join(sessionCwd, 'new.txt'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(await fs.readFile(path.join(sessionCwd, 'one.txt'), 'utf8')).toBe('first-file');

    // Overwrite=1 succeeds
    const overwriteRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/files/upload?path=.&overwrite=1`,
      headers: {
        cookie: authCookie,
        'content-type': conflictPayload.contentType,
      },
      payload: conflictPayload.body,
    });
    expect(overwriteRes.statusCode).toBe(200);
    expect(await fs.readFile(path.join(sessionCwd, 'one.txt'), 'utf8')).toBe('overwrite-attempt');
    expect(await fs.readFile(path.join(sessionCwd, 'new.txt'), 'utf8')).toBe('should-not-exist');

    // Oversize (> 1024 bytes configured in beforeAll) -> 413 and no temp files left behind
    const oversizePayload = buildMultipartPayload([
      { filename: 'huge.bin', content: Buffer.alloc(2048, 0x41) },
    ]);
    const oversizeRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/files/upload?path=.`,
      headers: {
        cookie: authCookie,
        'content-type': oversizePayload.contentType,
      },
      payload: oversizePayload.body,
    });
    expect(oversizeRes.statusCode).toBe(413);

    const remainingEntries = await fs.readdir(sessionCwd);
    expect(remainingEntries.some((name) => name.includes('.agyweb-upload-'))).toBe(false);
    expect(remainingEntries).not.toContain('huge.bin');
  });

  it('handles concurrent same-name uploads without overwrite atomically (one 200, one 409)', async () => {
    const payloadA = buildMultipartPayload([{ filename: 'race.txt', content: 'upload-a' }]);
    const payloadB = buildMultipartPayload([{ filename: 'race.txt', content: 'upload-b' }]);

    const [resA, resB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/sessions/${sessionId}/files/upload?path=.`,
        headers: {
          cookie: authCookie,
          'content-type': payloadA.contentType,
        },
        payload: payloadA.body,
      }),
      app.inject({
        method: 'POST',
        url: `/api/sessions/${sessionId}/files/upload?path=.`,
        headers: {
          cookie: authCookie,
          'content-type': payloadB.contentType,
        },
        payload: payloadB.body,
      }),
    ]);

    const sorted = [resA, resB].sort((a, b) => a.statusCode - b.statusCode);
    expect(sorted.map((r) => r.statusCode)).toEqual([200, 409]);
    expect(sorted[0]!.json()).toEqual({ uploaded: ['race.txt'] });
    expect(sorted[1]!.json()).toMatchObject({
      error: 'exists',
      conflicts: ['race.txt'],
    });

    const winnerContent = resA.statusCode === 200 ? 'upload-a' : 'upload-b';
    expect(await fs.readFile(path.join(sessionCwd, 'race.txt'), 'utf8')).toBe(winnerContent);

    const remainingEntries = await fs.readdir(sessionCwd);
    expect(remainingEntries.some((name) => name.includes('.agyweb-upload-'))).toBe(false);
  });

  it('downloads regular files with exact bytes and attachment headers, rejecting directories with 400', async () => {
    await fs.mkdir(path.join(sessionCwd, 'sub'));
    const bytes = Buffer.from('hello world \x00\x01\x02', 'binary');
    await fs.writeFile(path.join(sessionCwd, 'sub', 'my file.bin'), bytes);

    const dlRes = await app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/files/download?path=${encodeURIComponent('sub/my file.bin')}`,
      headers: { cookie: authCookie },
    });
    expect(dlRes.statusCode).toBe(200);
    expect(dlRes.headers['content-type']).toBe('application/octet-stream');
    expect(dlRes.headers['content-disposition']).toBe(
      "attachment; filename*=UTF-8''my%20file.bin",
    );
    expect(Number(dlRes.headers['content-length'])).toBe(bytes.length);
    expect(dlRes.rawPayload).toEqual(bytes);

    const dirRes = await app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/files/download?path=sub`,
      headers: { cookie: authCookie },
    });
    expect(dirRes.statusCode).toBe(400);
    expect(dirRes.json()).toMatchObject({ error: 'not_a_file' });
  });

  it('sanitizes traversal upload filenames to basename and rejects NUL bytes with 400', async () => {
    const traversalPayload = buildMultipartPayload([
      { filename: '../../evil.txt', content: 'contained' },
    ]);
    const traversalRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/files/upload?path=.`,
      headers: {
        cookie: authCookie,
        'content-type': traversalPayload.contentType,
      },
      payload: traversalPayload.body,
    });
    expect(traversalRes.statusCode).toBe(200);
    expect(traversalRes.json()).toEqual({ uploaded: ['evil.txt'] });
    expect(await fs.readFile(path.join(sessionCwd, 'evil.txt'), 'utf8')).toBe('contained');
    await expect(fs.stat(path.join(tmpDir, 'evil.txt'))).rejects.toMatchObject({
      code: 'ENOENT',
    });

    const nulPayload = buildMultipartPayload([
      { filename: 'bad\0name.txt', content: 'nope' },
    ]);
    const nulRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/files/upload?path=.`,
      headers: {
        cookie: authCookie,
        'content-type': nulPayload.contentType,
      },
      payload: nulPayload.body,
    });
    expect(nulRes.statusCode).toBe(400);
    expect(nulRes.json()).toMatchObject({ error: 'invalid_filename' });
  });
});
