import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventMsg, Session, TermServerMsg } from '@agy-web/shared';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket, { type RawData } from 'ws';
import { type AppConfig, ensureDirs, loadConfig } from '../src/config.js';
import { run } from '../src/exec.js';
import { buildApp } from '../src/index.js';
import { checkTmuxAvailable, extractSessionCookie, waitFor } from './helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOCK_AGY = path.join(__dirname, 'fixtures', 'mock-agy.sh');

const hasTmux = checkTmuxAvailable();

function rawToString(data: RawData): string {
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data).toString('utf8');
}

function connectWs(url: string, headers: Record<string, string>): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const onOpen = () => {
      ws.off('error', onError);
      resolve(ws);
    };
    const onError = (err: Error) => {
      ws.off('open', onOpen);
      reject(err);
    };
    ws.once('open', onOpen);
    ws.once('error', onError);
  });
}

function waitForClose(url: string, headers: Record<string, string>): Promise<{ code: number; reason: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once('close', (code, reason) => {
      resolve({ code, reason: reason.toString('utf8') });
    });
    ws.once('error', (err) => {
      reject(err);
    });
  });
}

describe.skipIf(!hasTmux)('ws PTY bridge integration', () => {
  const socket = `agyweb-ws-test-${process.pid}`;
  const password = 'ws-test-password';
  let tmpDir: string;
  let workspaceRoot: string;
  let dataDir: string;
  let tmuxConf: string;
  let cfg: AppConfig;
  let app: FastifyInstance;
  let baseUrl: string;
  let wsBaseUrl: string;
  let origin: string;
  let authCookie: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-ws-test-'));
    workspaceRoot = path.join(tmpDir, 'workspace');
    dataDir = path.join(tmpDir, 'data');
    tmuxConf = path.join(tmpDir, 'tmux.conf');
    await fs.writeFile(
      tmuxConf,
      ['set -g window-size latest', 'set -g status off', 'set -g history-limit 1000'].join('\n') +
        '\n',
      'utf8',
    );

    const passwordHash = await bcrypt.hash(password, 8);
    cfg = loadConfig({
      NODE_ENV: 'development',
      WORKSPACE_ROOT: workspaceRoot,
      DATA_DIR: dataDir,
      MAX_SESSIONS: '4',
      AGY_BIN: MOCK_AGY,
      TMUX_CONF: tmuxConf,
      TMUX_SOCKET: socket,
      APP_PASSWORD_HASH: passwordHash,
      SESSION_SECRET: 'd'.repeat(64),
      COOKIE_SECURE: 'false',
    });
    await ensureDirs(cfg);

    app = await buildApp(cfg, { logger: false });
    await app.listen({ port: 0, host: '127.0.0.1' });

    const addr = app.server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Expected TCP address');
    }
    origin = `http://127.0.0.1:${addr.port}`;
    baseUrl = origin;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}`;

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
    await app?.ctx.tmux.killServer().catch(() => {});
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
    app.ctx.ws.closeAll();
    app.ctx.sessions.abortAllDetectors();
    await app.ctx.tmux.killServer().catch(() => {});
    for (const s of app.ctx.store.list()) {
      await app.ctx.store.remove(s.id);
    }
    const entries = await fs.readdir(workspaceRoot);
    await Promise.all(
      entries.map((entry) => fs.rm(path.join(workspaceRoot, entry), { recursive: true, force: true })),
    );
  });

  async function createSession(name = 'WS Test'): Promise<Session> {
    await fs.mkdir(path.join(workspaceRoot, 'proj'), { recursive: true });
    const res = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: authCookie,
      },
      body: JSON.stringify({
        name,
        dirMode: 'existing',
        path: 'proj',
        mode: 'default',
      }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as Session;
  }

  it('bridges PTY I/O, handles resize/ping, survives detach & reconnects, and touches activity', async () => {
    const session = await createSession('Bridge');

    const eventsWs = await connectWs(`${wsBaseUrl}/ws/events`, {
      cookie: authCookie,
      origin,
    });
    const events: EventMsg[] = [];
    eventsWs.on('message', (data) => {
      events.push(JSON.parse(rawToString(data)) as EventMsg);
    });

    const ws = await connectWs(`${wsBaseUrl}/ws/sessions/${session.id}?cols=80&rows=24`, {
      cookie: authCookie,
      origin,
    });

    let binaryOutput = '';
    const textMessages: TermServerMsg[] = [];
    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        binaryOutput += rawToString(data);
      } else {
        textMessages.push(JSON.parse(rawToString(data)) as TermServerMsg);
      }
    });

    await waitFor(() => binaryOutput.includes('MOCK AGY'), 'initial MOCK AGY output');

    // Activity should have been touched via pty.onData
    await waitFor(
      () => events.some((e) => e.type === 'activity' && e.sessionId === session.id),
      'activity event',
    );

    // Send binary keystrokes and confirm echo
    ws.send(Buffer.from('hello\r', 'utf8'), { binary: true });
    await waitFor(() => binaryOutput.includes('hello'), 'echo hello');

    // Send ping control message -> expect pong
    ws.send(JSON.stringify({ type: 'ping' }));
    await waitFor(() => textMessages.some((m) => m.type === 'pong'), 'pong');

    // Send resize control message -> verify tmux client and window sizes update
    ws.send(JSON.stringify({ type: 'resize', cols: 100, rows: 30 }));
    await waitFor(async () => {
      const [{ stdout: clientOut }, { stdout: winOut }] = await Promise.all([
        run('tmux', [
          '-L',
          socket,
          'list-clients',
          '-t',
          `=agyweb-${session.id}`,
          '-F',
          '#{client_width}x#{client_height}',
        ]),
        run('tmux', [
          '-L',
          socket,
          'list-windows',
          '-t',
          `=agyweb-${session.id}`,
          '-F',
          '#{window_width}x#{window_height}',
        ]),
      ]);
      return clientOut.trim() === '100x30' && winOut.trim() === '100x30';
    }, 'tmux resize 100x30');

    // Close WebSocket -> tmux session must stay alive
    const closed = new Promise<void>((resolve) => ws.once('close', () => resolve()));
    ws.close();
    await closed;

    await waitFor(() => app.ctx.ws.activeCount(session.id) === 0, 'activeCount 0');
    expect(await app.ctx.tmux.hasSession(session.id)).toBe(true);

    // Reconnect -> tmux repaints screen with MOCK AGY / hello
    const ws2 = await connectWs(`${wsBaseUrl}/ws/sessions/${session.id}`, {
      cookie: authCookie,
      origin,
    });
    let reconnectedOutput = '';
    ws2.on('message', (data, isBinary) => {
      if (isBinary) {
        reconnectedOutput += rawToString(data);
      }
    });

    await waitFor(() => reconnectedOutput.includes('MOCK AGY'), 'reconnect MOCK AGY');

    ws2.close();
    eventsWs.close();
  });

  it('closes with 4401 on missing cookie or foreign Origin and 4404 on stopped session', async () => {
    const session = await createSession('Auth Checks');

    const noCookie = await waitForClose(`${wsBaseUrl}/ws/sessions/${session.id}`, {
      origin,
    });
    expect(noCookie.code).toBe(4401);

    const foreignOrigin = await waitForClose(`${wsBaseUrl}/ws/sessions/${session.id}`, {
      cookie: authCookie,
      origin: 'https://evil.example',
    });
    expect(foreignOrigin.code).toBe(4401);

    await app.ctx.tmux.killSession(session.id);

    const stopped = await waitForClose(`${wsBaseUrl}/ws/sessions/${session.id}`, {
      cookie: authCookie,
      origin,
    });
    expect(stopped.code).toBe(4404);
    expect(stopped.reason).toBe('stopped');

    const invalidId = await waitForClose(`${wsBaseUrl}/ws/sessions/bad-id!`, {
      cookie: authCookie,
      origin,
    });
    expect(invalidId.code).toBe(4404);
    expect(invalidId.reason).toBe('stopped');
  });

  it('sends {type:"exit"} and closes with 1000 when attached tmux session terminates', async () => {
    const session = await createSession('Exit While Attached');
    const ws = await connectWs(`${wsBaseUrl}/ws/sessions/${session.id}?cols=80&rows=24`, {
      cookie: authCookie,
      origin,
    });

    const textMessages: TermServerMsg[] = [];
    let binaryOutput = '';
    const closePromise = new Promise<{ code: number; reason: string }>((resolve) => {
      ws.once('close', (code, reason) => resolve({ code, reason: reason.toString('utf8') }));
    });

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        binaryOutput += rawToString(data);
      } else {
        textMessages.push(JSON.parse(rawToString(data)) as TermServerMsg);
      }
    });

    await waitFor(() => binaryOutput.includes('MOCK AGY'), 'attached banner');

    await app.ctx.tmux.killSession(session.id);

    const closed = await closePromise;
    expect(closed.code).toBe(1000);
    expect(textMessages).toContainEqual({ type: 'exit' });
  });

  it('does not expose SESSION_SECRET or APP_PASSWORD_HASH inside tmux pane env', async () => {
    const prevSecret = process.env.SESSION_SECRET;
    const prevHash = process.env.APP_PASSWORD_HASH;
    const prevGh = process.env.GH_TOKEN;

    process.env.SESSION_SECRET = 'super-secret-value-' + 'f'.repeat(45);
    process.env.APP_PASSWORD_HASH = '$2b$10$supersecrethashvalue';
    process.env.GH_TOKEN = 'ghp_allowed_token';

    let ws: WebSocket | undefined;
    try {
      const session = await createSession('Env Check');
      ws = await connectWs(`${wsBaseUrl}/ws/sessions/${session.id}?cols=80&rows=24`, {
        cookie: authCookie,
        origin,
      });

      let output = '';
      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          output += rawToString(data);
        }
      });

      await waitFor(() => output.includes('MOCK AGY'), 'MOCK AGY banner');

      // Exit mock-agy to fall back to bash and print env vars
      ws.send(Buffer.from('exit\r', 'utf8'), { binary: true });
      await new Promise((r) => setTimeout(r, 150));

      ws.send(
        Buffer.from(
          'printf "CHECK_SEC=%s CHECK_HASH=%s CHECK_GH=%s\\n" "${SESSION_SECRET:-unset}" "${APP_PASSWORD_HASH:-unset}" "${GH_TOKEN:-unset}"\r',
          'utf8',
        ),
        { binary: true },
      );

      await waitFor(
        () => output.includes('CHECK_SEC=unset CHECK_HASH=unset CHECK_GH=ghp_allowed_token'),
        'pane env check output',
      );
      expect(output).not.toContain('super-secret-value-');
      expect(output).not.toContain('supersecrethashvalue');
    } finally {
      ws?.close();
      if (prevSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSecret;

      if (prevHash === undefined) delete process.env.APP_PASSWORD_HASH;
      else process.env.APP_PASSWORD_HASH = prevHash;

      if (prevGh === undefined) delete process.env.GH_TOKEN;
      else process.env.GH_TOKEN = prevGh;
    }
  });
});
