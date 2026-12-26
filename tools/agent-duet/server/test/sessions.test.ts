import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventMsg, Session } from '@agy-web/shared';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AppConfig, ensureDirs, loadConfig } from '../src/config.js';
import { redactGitStderr } from '../src/dirs.js';
import { run } from '../src/exec.js';
import { buildApp } from '../src/index.js';
import { createSessionsService } from '../src/sessions.js';
import { checkTmuxAvailable, extractSessionCookie, waitFor } from './helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOCK_AGY = path.join(__dirname, 'fixtures', 'mock-agy.sh');

const hasTmux = checkTmuxAvailable();

describe.skipIf(!hasTmux)('sessions, dirs, and activity integration', () => {
  const socket = `agyweb-sess-test-${process.pid}`;
  const password = 'test-password-123';
  let tmpDir: string;
  let workspaceRoot: string;
  let dataDir: string;
  let tmuxConf: string;
  let cfg: AppConfig;
  let app: FastifyInstance;
  let authCookie: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-sessions-test-'));
    workspaceRoot = path.join(tmpDir, 'workspace');
    dataDir = path.join(tmpDir, 'data');
    tmuxConf = path.join(tmpDir, 'tmux.conf');
    await fs.writeFile(tmuxConf, 'set -g history-limit 1000\n', 'utf8');

    const passwordHash = await bcrypt.hash(password, 8);
    cfg = loadConfig({
      NODE_ENV: 'development',
      WORKSPACE_ROOT: workspaceRoot,
      DATA_DIR: dataDir,
      AGY_DISABLE_HOOK_INSTALL: '1',
      MAX_SESSIONS: '2',
      AGY_BIN: MOCK_AGY,
      TMUX_CONF: tmuxConf,
      TMUX_SOCKET: socket,
      APP_PASSWORD_HASH: passwordHash,
      SESSION_SECRET: 'b'.repeat(64),
      COOKIE_SECURE: 'false',
    });
    await ensureDirs(cfg);

    app = await buildApp(cfg, {
      logger: false,
      validateGitUrl: (url) =>
        /^(https:\/\/|ssh:\/\/|git@|file:\/\/)[^\s]+$/.test(url) && !url.includes('\0'),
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
    await app?.ctx.tmux.killServer().catch(() => {});
    await app?.close();
    if (typeof process.getuid === 'function') {
      const tmuxTmp = process.env.TMUX_TMPDIR || '/tmp';
      await fs
        .rm(path.join(tmuxTmp, `tmux-${process.getuid()}`, socket), { force: true })
        .catch(() => {});
    }
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    app.ctx.sessions.abortAllDetectors();
    await app.ctx.tmux.killServer().catch(() => {});
    for (const s of app.ctx.store.list()) {
      await app.ctx.store.remove(s.id);
      app.ctx.activity.clearSession(s.id);
    }
    // Clean workspace contents between tests
    const entries = await fs.readdir(workspaceRoot);
    await Promise.all(
      entries.map((entry) => fs.rm(path.join(workspaceRoot, entry), { recursive: true, force: true })),
    );
  });

  it('lists directories only via GET /api/dirs and respects ?hidden=1', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'beta'));
    await fs.mkdir(path.join(workspaceRoot, 'alpha'));
    await fs.mkdir(path.join(workspaceRoot, '.hidden-dir'));
    await fs.writeFile(path.join(workspaceRoot, 'notes.txt'), 'hi');

    const res = await app.inject({
      method: 'GET',
      url: '/api/dirs',
      headers: { cookie: authCookie },
    });
    expect(res.statusCode).toBe(200);
    const dirsBody = res.json() as Record<string, unknown>;
    expect(dirsBody).toEqual({
      path: '',
      entries: [
        { name: 'alpha', type: 'dir', size: expect.any(Number), mtime: expect.any(String) },
        { name: 'beta', type: 'dir', size: expect.any(Number), mtime: expect.any(String) },
      ],
    });
    expect('atRoot' in dirsBody).toBe(false);

    const hiddenRes = await app.inject({
      method: 'GET',
      url: '/api/dirs?hidden=1',
      headers: { cookie: authCookie },
    });
    expect(hiddenRes.statusCode).toBe(200);
    expect((hiddenRes.json() as { entries: { name: string }[] }).entries.map((e) => e.name)).toEqual([
      '.hidden-dir',
      'alpha',
      'beta',
    ]);

    const traversal = await app.inject({
      method: 'GET',
      url: '/api/dirs?path=../',
      headers: { cookie: authCookie },
    });
    expect(traversal.statusCode).toBe(403);
  });

  it('creates existing and new dir sessions, rejects duplicates/traversal, and enforces MAX_SESSIONS', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'proj1'));

    const create1 = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'First Session',
        dirMode: 'existing',
        path: 'proj1',
        mode: 'plan',
      },
    });
    expect(create1.statusCode).toBe(201);
    const sess1 = create1.json() as Session;
    expect(sess1.id).toMatch(/^[a-z0-9]{10}$/);
    expect(sess1.status).toBe('open');
    expect(sess1.cwd).toBe(await fs.realpath(path.join(workspaceRoot, 'proj1')));

    // Creating 'new' on an existing directory fails with 409
    const dupNew = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Dup Dir',
        dirMode: 'new',
        path: 'proj1',
        mode: 'default',
      },
    });
    expect(dupNew.statusCode).toBe(409);

    // Path traversal is rejected with 403
    const traversal = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Evil',
        dirMode: 'existing',
        path: '../outside',
        mode: 'default',
      },
    });
    expect(traversal.statusCode).toBe(403);

    // Creating a second session with dirMode: 'new' succeeds
    const create2 = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Second Session',
        dirMode: 'new',
        path: 'proj2',
        mode: 'auto',
      },
    });
    expect(create2.statusCode).toBe(201);
    const sess2 = create2.json() as Session;
    const proj2Stat = await fs.stat(path.join(workspaceRoot, 'proj2'));
    expect(proj2Stat.isDirectory()).toBe(true);

    // 3rd session hits MAX_SESSIONS=2 -> 409
    const create3 = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Third Session',
        dirMode: 'new',
        path: 'proj3',
        mode: 'default',
      },
    });
    expect(create3.statusCode).toBe(409);
    expect((create3.json() as { error: string }).error).toBe('max_sessions');

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/sessions',
      headers: { cookie: authCookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.headers['x-max-sessions']).toBe('2');
    const list = listRes.json() as Session[];
    expect(list.map((s) => s.id)).toEqual([sess1.id, sess2.id]);
    expect(list.every((s) => s.status === 'open')).toBe(true);
  });

  it('supports PATCH rename/detach, external kill -> stopped, restart with -r <uuid>, and DELETE', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'proj-life'));
    const convUuid = 'f243a74a-d54d-4edd-9f52-6c90de18fd47';

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Original',
        dirMode: 'existing',
        path: 'proj-life',
        mode: 'default',
        conversationId: convUuid,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as Session;

    // Invalid id param -> 400
    const badIdRes = await app.inject({
      method: 'PATCH',
      url: '/api/sessions/bad-id',
      headers: { cookie: authCookie },
      payload: { name: 'X' },
    });
    expect(badIdRes.statusCode).toBe(400);

    // Rename & detach
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/sessions/${created.id}`,
      headers: { cookie: authCookie },
      payload: { name: 'Renamed', view: 'detached' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json()).toMatchObject({
      id: created.id,
      name: 'Renamed',
      view: 'detached',
      status: 'detached',
    });

    // Restart while alive -> 409
    const restartAlive = await app.inject({
      method: 'POST',
      url: `/api/sessions/${created.id}/restart`,
      headers: { cookie: authCookie },
    });
    expect(restartAlive.statusCode).toBe(409);

    // Kill tmux session externally -> status becomes 'stopped'
    await app.ctx.tmux.killSession(created.id);
    const listAfterKill = await app.inject({
      method: 'GET',
      url: '/api/sessions',
      headers: { cookie: authCookie },
    });
    expect(listAfterKill.statusCode).toBe(200);
    expect(listAfterKill.json()).toMatchObject([
      { id: created.id, status: 'stopped', conversationId: convUuid },
    ]);

    // Restart -> alive again and mock receives -r <uuid>
    const restartRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${created.id}/restart`,
      headers: { cookie: authCookie },
    });
    expect(restartRes.statusCode).toBe(200);
    expect(restartRes.json()).toMatchObject({
      id: created.id,
      status: 'open',
      view: 'open',
    });

    await waitFor(async () => {
      const { stdout } = await run('tmux', [
        '-L',
        socket,
        'capture-pane',
        '-t',
        `=agyweb-${created.id}:`,
        '-p',
      ]);
      return stdout.includes(`MOCK AGY -r ${convUuid}`);
    });

    // Delete session -> 204 and gone
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/sessions/${created.id}`,
      headers: { cookie: authCookie },
    });
    expect(delRes.statusCode).toBe(204);
    expect(await app.ctx.tmux.hasSession(created.id)).toBe(false);

    const delAgain = await app.inject({
      method: 'DELETE',
      url: `/api/sessions/${created.id}`,
      headers: { cookie: authCookie },
    });
    expect(delAgain.statusCode).toBe(404);
  });

  it('serves /api/agy/models and /api/agy/conversations from mock-agy', async () => {
    const modelsRes = await app.inject({
      method: 'GET',
      url: '/api/agy/models',
      headers: { cookie: authCookie },
    });
    expect(modelsRes.statusCode).toBe(200);
    const modelsBody = modelsRes.json() as { models: { id: string; label: string }[] };
    expect(modelsBody.models.length).toBeGreaterThan(10);
    expect(modelsBody.models[0]).toEqual({
      id: 'gemini-4-neon-high',
      label: 'Gemini Neon (High)',
    });

    const convsRes = await app.inject({
      method: 'GET',
      url: '/api/agy/conversations',
      headers: { cookie: authCookie },
    });
    expect(convsRes.statusCode).toBe(200);
    const convsBody = convsRes.json() as { conversations: { id: string }[] };
    expect(convsBody.conversations).toHaveLength(8);
  });

  it('clones a local bare git repo using injected validator and rejects file:// in default prod validator', async () => {
    const srcRepo = path.join(tmpDir, 'src-repo');
    const bareRepo = path.join(tmpDir, 'bare-repo.git');
    await fs.mkdir(srcRepo, { recursive: true });
    await run('git', ['init'], { cwd: srcRepo });
    await fs.writeFile(path.join(srcRepo, 'README.md'), '# Hello\n');
    await run('git', ['add', 'README.md'], { cwd: srcRepo });
    await run(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'],
      { cwd: srcRepo },
    );
    await run('git', ['clone', '--bare', srcRepo, bareRepo]);

    const cloneRes = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Cloned Repo',
        dirMode: 'clone',
        path: 'cloned-proj',
        gitUrl: `file://${bareRepo}`,
        mode: 'default',
      },
    });
    expect(cloneRes.statusCode).toBe(201);
    const clonedReadme = await fs.readFile(
      path.join(workspaceRoot, 'cloned-proj', 'README.md'),
      'utf8',
    );
    expect(clonedReadme).toBe('# Hello\n');

    // Failed clone cleans up partial target and returns 422
    const badCloneRes = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Bad Clone',
        dirMode: 'clone',
        path: 'failed-clone',
        gitUrl: `file://${path.join(tmpDir, 'does-not-exist.git')}`,
        mode: 'default',
      },
    });
    expect(badCloneRes.statusCode).toBe(422);
    await expect(fs.stat(path.join(workspaceRoot, 'failed-clone'))).rejects.toThrow();

    // Production app without injected validator rejects file://
    const prodApp = await buildApp(cfg, { logger: false });
    try {
      const prodLogin = await prodApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { password },
      });
      const prodCookie = extractSessionCookie(prodLogin.headers);
      const rejected = await prodApp.inject({
        method: 'POST',
        url: '/api/sessions',
        headers: { cookie: prodCookie },
        payload: {
          name: 'Blocked File URL',
          dirMode: 'clone',
          path: 'blocked-clone',
          gitUrl: `file://${bareRepo}`,
          mode: 'default',
        },
      });
      expect(rejected.statusCode).toBe(400);
    } finally {
      await prodApp.close();
    }
  });

  it('detects new conversation ID from dynamic mock-agy output and pushes update', async () => {
    const convFile = path.join(tmpDir, 'dynamic-conversations.txt');
    const dynamicAgy = path.join(tmpDir, 'dynamic-agy.sh');
    const existingId = '11111111-1111-1111-1111-111111111111';
    const detectedId = '22222222-2222-2222-2222-222222222222';

    await fs.writeFile(
      convFile,
      [
        'Saved conversations: 1 (total 1.0 MB)',
        '',
        'ID                                    SIZE     MODIFIED          STATUS  TITLE',
        `${existingId}  1.0 MB   2026-12-26 01:00  idle    Existing`,
        '',
      ].join('\n'),
      'utf8',
    );

    await fs.writeFile(
      dynamicAgy,
      [
        '#!/usr/bin/env bash',
        'if [[ "${1:-}" == "conversations" && "${2:-}" == "list" ]]; then',
        `  cat "${convFile}"`,
        '  exit 0',
        'fi',
        'echo "MOCK AGY $*"',
        'while IFS= read -r line; do [[ "$line" == "exit" ]] && exit 0; done',
      ].join('\n'),
      { mode: 0o755 },
    );

    const detectorSocket = `agyweb-detect-test-${process.pid}`;
    const detectorCfg = loadConfig({
      NODE_ENV: 'development',
      WORKSPACE_ROOT: workspaceRoot,
      DATA_DIR: path.join(tmpDir, 'detect-data'),
      MAX_SESSIONS: '2',
      AGY_BIN: dynamicAgy,
      TMUX_CONF: tmuxConf,
      TMUX_SOCKET: detectorSocket,
      APP_PASSWORD_HASH: cfg.passwordHash,
      SESSION_SECRET: 'c'.repeat(64),
      COOKIE_SECURE: 'false',
    });
    await ensureDirs(detectorCfg);

    const detectorApp = await buildApp(detectorCfg, {
      logger: false,
      detectIntervals: [100, 100, 100, 100, 100],
    });

    try {
      const loginRes = await detectorApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { password },
      });
      const cookie = extractSessionCookie(loginRes.headers);

      await fs.mkdir(path.join(workspaceRoot, 'detect-proj'), { recursive: true });
      const createRes = await detectorApp.inject({
        method: 'POST',
        url: '/api/sessions',
        headers: { cookie },
        payload: {
          name: 'Detect Me',
          dirMode: 'existing',
          path: 'detect-proj',
          mode: 'default',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json() as Session;
      expect(created.conversationId).toBeUndefined();

      // Append a new conversation row while detector is polling
      await fs.appendFile(
        convFile,
        `${detectedId}  2.0 MB   2026-12-26 02:00  idle    New Conv\n`,
        'utf8',
      );

      await waitFor(async () => {
        const s = detectorApp.ctx.store.get(created.id);
        return s?.conversationId === detectedId;
      });

      const listRes = await detectorApp.inject({
        method: 'GET',
        url: '/api/sessions',
        headers: { cookie },
      });
      expect(listRes.json()).toMatchObject([
        { id: created.id, conversationId: detectedId },
      ]);
    } finally {
      await detectorApp.ctx.tmux.killServer().catch(() => {});
      await detectorApp.close();
      if (typeof process.getuid === 'function') {
        const tmuxTmp = process.env.TMUX_TMPDIR || '/tmp';
        await fs
          .rm(path.join(tmuxTmp, `tmux-${process.getuid()}`, detectorSocket), { force: true })
          .catch(() => {});
      }
    }
  });

  it('adopts orphan tmux sessions and broadcasts /ws/events on activity and liveness changes', async () => {
    const orphanId = 'orphan0001';
    await app.ctx.tmux.newSession(orphanId, workspaceRoot, ['bash', '-lc', 'sleep 30']);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/sessions',
      headers: { cookie: authCookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()).toMatchObject([
      {
        id: orphanId,
        name: orphanId,
        mode: 'default',
        view: 'detached',
        status: 'detached',
      },
    ]);

    const ws = await app.injectWS('/ws/events', {
      headers: {
        cookie: authCookie,
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
      },
    });

    try {
      const messages: EventMsg[] = [];
      ws.on('message', (data) => {
        messages.push(JSON.parse(data.toString()) as EventMsg);
      });

      await waitFor(async () => messages.some((m) => m.type === 'sessions'));
      const initialMsg = messages.find((m) => m.type === 'sessions');
      expect(initialMsg).toMatchObject({ type: 'sessions', maxSessions: 2 });

      // Deterministically seed lastLiveIds before starting the background poller
      await app.ctx.activity.pollNow();
      app.ctx.activity.start();

      // Touch activity and verify broadcast
      app.ctx.activity.touch(orphanId);
      await waitFor(async () =>
        messages.some((m) => m.type === 'activity' && m.sessionId === orphanId),
      );

      // Kill tmux session externally and verify poller broadcasts updated sessions list
      await app.ctx.tmux.killSession(orphanId);
      await waitFor(async () =>
        messages.some(
          (m) =>
            m.type === 'sessions' &&
            m.sessions.some((s) => s.id === orphanId && s.status === 'stopped'),
        ),
      );
    } finally {
      app.ctx.activity.stop();
      ws.close();
    }
  });

  it('ignores orphan tmux sessions with non-10-char ids in /api/sessions', async () => {
    await app.ctx.tmux.newSession('bad_orphan', workspaceRoot, ['bash', '-lc', 'sleep 30']);
    try {
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/sessions',
        headers: { cookie: authCookie },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json()).toEqual([]);
    } finally {
      await app.ctx.tmux.killSession('bad_orphan').catch(() => {});
    }
  });

  it('handles concurrent create while reconcile poller runs without 500 or orphan adoption', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'race-proj'), { recursive: true });

    let polling = true;
    const poller = (async () => {
      while (polling) {
        await app.ctx.sessions.reconcile();
        await new Promise((r) => setTimeout(r, 2));
      }
    })();

    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/sessions',
        headers: { cookie: authCookie },
        payload: {
          name: 'Poller Safe',
          dirMode: 'existing',
          path: 'race-proj',
          mode: 'default',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json() as Session;
      expect(created.name).toBe('Poller Safe');
    } finally {
      polling = false;
      await poller;
    }

    const sessions = await app.ctx.sessions.reconcile();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.name).toBe('Poller Safe');
  });

  it('serializes concurrent restarts of the same stopped session (one 200, one 409)', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'restart-race'), { recursive: true });
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Restart Race',
        dirMode: 'existing',
        path: 'restart-race',
        mode: 'default',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as Session;

    await app.ctx.tmux.killSession(created.id);

    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/sessions/${created.id}/restart`,
        headers: { cookie: authCookie },
      }),
      app.inject({
        method: 'POST',
        url: `/api/sessions/${created.id}/restart`,
        headers: { cookie: authCookie },
      }),
    ]);

    const codes = [r1.statusCode, r2.statusCode].sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
  });

  it('enforces MAX_SESSIONS under concurrent creates and cleans up rejected new dirs', async () => {
    const results = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        app.inject({
          method: 'POST',
          url: '/api/sessions',
          headers: { cookie: authCookie },
          payload: {
            name: `Concurrent ${n}`,
            dirMode: 'new',
            path: `conc-${n}`,
            mode: 'default',
          },
        }),
      ),
    );

    const statusCounts = results.reduce<Record<number, number>>((acc, r) => {
      acc[r.statusCode] = (acc[r.statusCode] ?? 0) + 1;
      return acc;
    }, {});
    expect(statusCounts[201]).toBe(2);
    expect(statusCounts[409]).toBe(2);
    expect(await app.ctx.tmux.listSessions()).toHaveLength(2);
    expect(app.ctx.store.list()).toHaveLength(2);

    const createdPaths = results
      .filter((r) => r.statusCode === 201)
      .map((r) => path.basename((r.json() as Session).cwd));
    const wsEntries = await fs.readdir(workspaceRoot);
    expect(wsEntries.sort()).toEqual(createdPaths.sort());
  });

  it('returns 400 on restart when stored session metadata has invalid agy args', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'bad-meta'), { recursive: true });
    const badId = 'badmeta001';
    const now = new Date().toISOString();
    await app.ctx.store.create({
      id: badId,
      name: 'Bad Meta',
      cwd: await fs.realpath(path.join(workspaceRoot, 'bad-meta')),
      model: '--invalid-model',
      mode: 'default',
      view: 'open',
      order: 0,
      createdAt: now,
      lastStartedAt: now,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/sessions/${badId}/restart`,
      headers: { cookie: authCookie },
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: string }).error).toBe('invalid_agy_args');
  });

  it('rolls back reserved metadata if tmux.newSession fails', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'rollback-proj'), { recursive: true });
    const fakeTmux = {
      ...app.ctx.tmux,
      newSession: vi.fn(async () => {
        throw new Error('tmux launch failed');
      }),
    };
    const svc = createSessionsService({
      config: cfg,
      store: app.ctx.store,
      tmux: fakeTmux,
      agy: app.ctx.agy,
      activity: app.ctx.activity,
    });

    const Fastify = (await import('fastify')).default;
    const localApp = Fastify({ logger: false });
    svc.registerRoutes(localApp);

    try {
      const res = await localApp.inject({
        method: 'POST',
        url: '/api/sessions',
        payload: {
          name: 'Rollback Test',
          dirMode: 'existing',
          path: 'rollback-proj',
          mode: 'default',
        },
      });
      expect(res.statusCode).toBe(500);
      expect(app.ctx.store.list()).toEqual([]);
    } finally {
      await localApp.close();
    }
  });

  it('redacts URL userinfo for any scheme and Authorization Basic/Bearer headers in git stderr', () => {
    const raw = [
      'fatal: unable to access https://alice:s3cr3t@github.com/org/repo.git/',
      'remote: ssh://deploy:pw@git.example.com/repo.git',
      'http://tokenonly@127.0.0.1/repo.git',
      'git+ssh://user:pass@host.internal/a/b.git',
      'Authorization: Basic dXNlcjpwYXNz',
      'authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
      'token: ghp_secret1234567890',
    ].join('\n');

    const redacted = redactGitStderr(raw);
    expect(redacted).not.toContain('s3cr3t');
    expect(redacted).not.toContain('alice');
    expect(redacted).not.toContain('pw@');
    expect(redacted).not.toContain('deploy');
    expect(redacted).not.toContain('tokenonly');
    expect(redacted).not.toContain('pass@');
    expect(redacted).not.toContain('dXNlcjpwYXNz');
    expect(redacted).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(redacted).not.toContain('ghp_secret1234567890');
    expect(redacted).toContain('https://***:***@github.com/org/repo.git/');
    expect(redacted).toContain('ssh://***:***@git.example.com/repo.git');
    expect(redacted).toContain('http://***@127.0.0.1/repo.git');
    expect(redacted).toContain('git+ssh://***:***@host.internal/a/b.git');
    expect(redacted).toContain('Authorization: Basic ***');
    expect(redacted).toContain('authorization: Bearer ***');
  });

  it('aborts in-flight git clone on client disconnect, removes target dir, and starts no session', async () => {
    let gitRequestedResolve!: () => void;
    const gitRequested = new Promise<void>((resolve) => {
      gitRequestedResolve = resolve;
    });

    const slowGitServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/x-git-upload-pack-advertisement' });
      gitRequestedResolve();
    });
    await new Promise<void>((resolve) => slowGitServer.listen(0, '127.0.0.1', resolve));
    const gitAddr = slowGitServer.address();
    if (!gitAddr || typeof gitAddr === 'string') {
      throw new Error('Expected TCP address for slow git server');
    }

    const abortSocket = `agyweb-abort-test-${process.pid}`;
    const abortCfg = loadConfig({
      NODE_ENV: 'development',
      WORKSPACE_ROOT: workspaceRoot,
      DATA_DIR: path.join(tmpDir, 'abort-data'),
      MAX_SESSIONS: '2',
      AGY_BIN: MOCK_AGY,
      TMUX_CONF: tmuxConf,
      TMUX_SOCKET: abortSocket,
      APP_PASSWORD_HASH: cfg.passwordHash,
      SESSION_SECRET: 'f'.repeat(64),
      COOKIE_SECURE: 'false',
    });
    await ensureDirs(abortCfg);

    const abortApp = await buildApp(abortCfg, {
      logger: false,
      validateGitUrl: (url) => /^http:\/\/127\.0\.0\.1:\d+\//.test(url),
    });

    try {
      await abortApp.listen({ port: 0, host: '127.0.0.1' });
      const appAddr = abortApp.server.address();
      if (!appAddr || typeof appAddr === 'string') {
        throw new Error('Expected TCP address for abortApp');
      }

      const loginRes = await abortApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { password },
      });
      const cookie = extractSessionCookie(loginRes.headers);

      const clientAc = new AbortController();
      const fetchPromise = fetch(`http://127.0.0.1:${appAddr.port}/api/sessions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie,
        },
        body: JSON.stringify({
          name: 'Aborted Clone',
          dirMode: 'clone',
          path: 'aborted-clone-dir',
          gitUrl: `http://127.0.0.1:${gitAddr.port}/repo.git`,
          mode: 'default',
        }),
        signal: clientAc.signal,
      });

      await gitRequested;
      clientAc.abort();

      await expect(fetchPromise).rejects.toThrow();

      await waitFor(async () => {
        try {
          await fs.stat(path.join(workspaceRoot, 'aborted-clone-dir'));
          return false;
        } catch (err) {
          return (err as NodeJS.ErrnoException).code === 'ENOENT';
        }
      });

      expect(abortApp.ctx.store.list()).toEqual([]);
      expect(await abortApp.ctx.tmux.listSessions()).toEqual([]);
    } finally {
      slowGitServer.closeAllConnections?.();
      slowGitServer.close();
      await abortApp.ctx.tmux.killServer().catch(() => {});
      await abortApp.close();
      if (typeof process.getuid === 'function') {
        const tmuxTmp = process.env.TMUX_TMPDIR || '/tmp';
        await fs
          .rm(path.join(tmuxTmp, `tmux-${process.getuid()}`, abortSocket), { force: true })
          .catch(() => {});
      }
    }
  });

  it('does not re-broadcast duplicate sessions event on poll tick after mutating endpoint broadcast', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'dedupe-proj'), { recursive: true });

    const ws = await app.injectWS('/ws/events', {
      headers: {
        cookie: authCookie,
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
      },
    });

    const sessionMsgs: EventMsg[] = [];
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString()) as EventMsg;
      if (msg.type === 'sessions') {
        sessionMsgs.push(msg);
      }
    });

    try {
      await waitFor(async () => sessionMsgs.length >= 1, {
        label: 'initial sessions msg',
        timeoutMs: 2000,
      });
      await app.ctx.activity.pollNow();
      app.ctx.activity.start();
      expect(sessionMsgs).toHaveLength(1);

      // Mutating endpoint creates a session and broadcasts once
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/sessions',
        headers: { cookie: authCookie },
        payload: {
          name: 'No Dup Broadcast',
          dirMode: 'existing',
          path: 'dedupe-proj',
          mode: 'default',
        },
      });
      expect(createRes.statusCode).toBe(201);

      await waitFor(async () => sessionMsgs.length >= 2, {
        label: 'post-create sessions msg',
        timeoutMs: 2000,
      });

      // Poll tick after mutating broadcast should not emit a duplicate sessions event
      await app.ctx.activity.pollNow();
      expect(sessionMsgs).toHaveLength(2);
    } finally {
      app.ctx.activity.stop();
      ws.close();
    }
  });

  it('returns 200 with empty list and error when agy CLI fails for models or conversations', async () => {
    const failingAgy = {
      ...app.ctx.agy,
      listModels: vi.fn(async () => {
        throw new Error('agy binary missing');
      }),
      listConversations: vi.fn(async () => {
        throw new Error('conversations failed');
      }),
    };
    const svc = createSessionsService({
      config: cfg,
      store: app.ctx.store,
      tmux: app.ctx.tmux,
      agy: failingAgy,
      activity: app.ctx.activity,
    });

    const Fastify = (await import('fastify')).default;
    const localApp = Fastify({ logger: false });
    svc.registerRoutes(localApp);

    try {
      const modelsRes = await localApp.inject({ method: 'GET', url: '/api/agy/models' });
      expect(modelsRes.statusCode).toBe(200);
      expect(modelsRes.json()).toEqual({ models: [], error: 'agy binary missing' });

      const convsRes = await localApp.inject({ method: 'GET', url: '/api/agy/conversations' });
      expect(convsRes.statusCode).toBe(200);
      expect(convsRes.json()).toEqual({ conversations: [], error: 'conversations failed' });
    } finally {
      await localApp.close();
    }
  });

  it('rejects restart when cwd is deleted (404), replaced by a file (422), or MAX_SESSIONS is reached (409)', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'gone-proj'), { recursive: true });
    await fs.mkdir(path.join(workspaceRoot, 'other-1'), { recursive: true });
    await fs.mkdir(path.join(workspaceRoot, 'other-2'), { recursive: true });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Will Stop',
        dirMode: 'existing',
        path: 'gone-proj',
        mode: 'default',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const stopped = createRes.json() as Session;
    await app.ctx.tmux.killSession(stopped.id);

    // Fill MAX_SESSIONS=2 with two other live sessions
    const r1 = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: { name: 'Other 1', dirMode: 'existing', path: 'other-1', mode: 'default' },
    });
    const r2 = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: { name: 'Other 2', dirMode: 'existing', path: 'other-2', mode: 'default' },
    });
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);

    // Restart while MAX_SESSIONS live -> 409
    const maxRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${stopped.id}/restart`,
      headers: { cookie: authCookie },
    });
    expect(maxRes.statusCode).toBe(409);
    expect((maxRes.json() as { error: string }).error).toBe('max_sessions');

    // Free one slot so MAX_SESSIONS check passes
    await app.inject({
      method: 'DELETE',
      url: `/api/sessions/${(r2.json() as Session).id}`,
      headers: { cookie: authCookie },
    });

    // Replace cwd with a regular file -> 422 not_a_directory
    await fs.rm(path.join(workspaceRoot, 'gone-proj'), { recursive: true, force: true });
    await fs.writeFile(path.join(workspaceRoot, 'gone-proj'), 'not a dir', 'utf8');
    const notDirRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${stopped.id}/restart`,
      headers: { cookie: authCookie },
    });
    expect(notDirRes.statusCode).toBe(422);
    expect((notDirRes.json() as { error: string }).error).toBe('not_a_directory');

    // Delete cwd completely -> 404 not_found
    await fs.rm(path.join(workspaceRoot, 'gone-proj'), { force: true });
    const deletedRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${stopped.id}/restart`,
      headers: { cookie: authCookie },
    });
    expect(deletedRes.statusCode).toBe(404);
    expect((deletedRes.json() as { error: string }).error).toBe('not_found');
  });

  it('hydrates workState in GET /api/sessions and clears hook file on restart and delete', async () => {
    await fs.mkdir(path.join(workspaceRoot, 'status-proj'), { recursive: true });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: authCookie },
      payload: {
        name: 'Status Test',
        dirMode: 'existing',
        path: 'status-proj',
        mode: 'default',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as Session;
    const hookFile = path.join(cfg.hookEventsDir, `${created.id}.json`);
    const eventAt = Date.now() + 10;

    await fs.writeFile(
      hookFile,
      JSON.stringify({ event: 'Stop', terminationReason: 'NO_TOOL_CALL', at: eventAt }),
      'utf8',
    );
    await app.ctx.activity.pollNow();

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/sessions',
      headers: { cookie: authCookie },
    });
    expect(listRes.statusCode).toBe(200);
    const found = (listRes.json() as Session[]).find((s) => s.id === created.id);
    expect(found?.workState).toBe('done');
    expect(found?.workStateAt).toBe(eventAt);

    // Stop tmux session and restart -> hook file is cleared
    await app.ctx.tmux.killSession(created.id);
    const restartRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${created.id}/restart`,
      headers: { cookie: authCookie },
    });
    expect(restartRes.statusCode).toBe(200);
    const restarted = restartRes.json() as Session;
    expect(restarted.workState).toBeUndefined();
    await expect(fs.stat(hookFile)).rejects.toThrow();

    // Write another hook file and delete session -> hook file is cleared
    await fs.writeFile(
      hookFile,
      JSON.stringify({ event: 'PreInvocation', at: Date.now() + 20 }),
      'utf8',
    );
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/sessions/${created.id}`,
      headers: { cookie: authCookie },
    });
    expect(delRes.statusCode).toBe(204);
    await expect(fs.stat(hookFile)).rejects.toThrow();
  });
});
