import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildLaunchCommand } from '../src/agy.js';
import { run } from '../src/exec.js';
import { createTmux, type TmuxClient } from '../src/tmux.js';
import { checkTmuxAvailable, waitFor } from './helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOCK_AGY = path.join(__dirname, 'fixtures', 'mock-agy.sh');

const hasTmux = checkTmuxAvailable();

describe.skipIf(!hasTmux)('tmux integration', () => {
  const socket = `agyweb-test-${process.pid}`;
  let tmpDir: string;
  let tmuxConf: string;
  let tmux: TmuxClient;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-tmux-test-'));
    tmuxConf = path.join(tmpDir, 'tmux.conf');
    await fs.writeFile(tmuxConf, 'set -g history-limit 1000\n', 'utf8');
    tmux = createTmux({ tmuxSocket: socket, tmuxConf });
  });

  afterAll(async () => {
    await tmux?.killServer().catch(() => {});
    if (typeof process.getuid === 'function') {
      const tmuxTmp = process.env.TMUX_TMPDIR || '/tmp';
      await fs
        .rm(path.join(tmuxTmp, `tmux-${process.getuid()}`, socket), {
          force: true,
        })
        .catch(() => {});
    }
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('returns empty lists and false when no server or session exists', async () => {
    expect(await tmux.hasSession('missing01')).toBe(false);
    expect(await tmux.listSessions()).toEqual([]);
    expect((await tmux.activity()).size).toBe(0);
    await expect(tmux.killSession('missing01')).resolves.toBeUndefined();
  });

  it('treats a missing session as absent when the server is alive with zero sessions (exit-empty off)', async () => {
    const emptySocket = `${socket}-empty`;
    const conf = path.join(tmpDir, 'tmux-exit-empty-off.conf');
    await fs.writeFile(conf, 'set -g exit-empty off\n', 'utf8');
    const emptyTmux = createTmux({ tmuxSocket: emptySocket, tmuxConf: conf });
    try {
      await emptyTmux.newSession('keepalive1', tmpDir, ['sleep', '60']);
      await emptyTmux.killSession('keepalive1');
      // Server keeps running with no sessions; tmux now answers "no current target".
      expect(await emptyTmux.hasSession('missing01')).toBe(false);
      await expect(emptyTmux.killSession('missing01')).resolves.toBeUndefined();
      expect(await emptyTmux.listSessions()).toEqual([]);
      expect(await emptyTmux.exitCopyMode('missing01').catch(() => false)).toBe(false);
    } finally {
      await emptyTmux.killServer().catch(() => {});
    }
  });

  it('manages session lifecycle: newSession, hasSession, listSessions, activity, attachArgs, killSession', async () => {
    const id = 'sess000001';
    const cmd = buildLaunchCommand(['--mode', 'plan']);

    await tmux.newSession(id, tmpDir, cmd, { AGY_BIN: MOCK_AGY });

    expect(await tmux.hasSession(id)).toBe(true);
    expect(await tmux.listSessions()).toContain(id);

    const activityMap = await tmux.activity();
    const ts = activityMap.get(id);
    expect(typeof ts).toBe('number');
    expect(ts!).toBeGreaterThan(0);

    const attach = tmux.attachArgs(id);
    expect(attach).toEqual({
      file: 'tmux',
      args: ['-L', socket, '-f', tmuxConf, 'attach-session', '-t', `=agyweb-${id}`],
    });

    await waitFor(async () => {
      const { stdout } = await run('tmux', [
        '-L',
        socket,
        'capture-pane',
        '-t',
        `=agyweb-${id}:`,
        '-p',
      ]);
      return stdout.includes('MOCK AGY --mode plan');
    });

    await tmux.killSession(id);
    expect(await tmux.hasSession(id)).toBe(false);
    expect(await tmux.listSessions()).not.toContain(id);
  });

  it('falls back to an interactive bash shell when agy exits immediately', async () => {
    const id = 'sess000002';
    const cmd = buildLaunchCommand(['--exit-now']);

    await tmux.newSession(id, tmpDir, cmd, {
      AGY_BIN: MOCK_AGY,
      MOCK_AGY_EXIT: '1',
    });

    try {
      await waitFor(async () => {
        const [{ stdout: captured }, { stdout: paneCmd }] = await Promise.all([
          run('tmux', ['-L', socket, 'capture-pane', '-t', `=agyweb-${id}:`, '-p']),
          run('tmux', [
            '-L',
            socket,
            'list-panes',
            '-t',
            `=agyweb-${id}`,
            '-F',
            '#{pane_current_command}',
          ]),
        ]);
        return captured.includes('MOCK AGY --exit-now') && paneCmd.trim() === 'bash';
      });

      expect(await tmux.hasSession(id)).toBe(true);

      // Confirm the pane is running bash and executes commands regardless of host PS1
      const { stdout: paneCmd } = await run('tmux', [
        '-L',
        socket,
        'list-panes',
        '-t',
        `=agyweb-${id}`,
        '-F',
        '#{pane_current_command}',
      ]);
      expect(paneCmd.trim()).toBe('bash');

      await run('tmux', [
        '-L',
        socket,
        'send-keys',
        '-t',
        `=agyweb-${id}:`,
        'echo BASH_OK',
        'Enter',
      ]);
      await waitFor(async () => {
        const { stdout } = await run('tmux', [
          '-L',
          socket,
          'capture-pane',
          '-t',
          `=agyweb-${id}:`,
          '-p',
        ]);
        return /^BASH_OK$/m.test(stdout);
      });
    } finally {
      await tmux.killSession(id).catch(() => {});
    }
    expect(await tmux.hasSession(id)).toBe(false);
  });

  it('ignores sessions whose id does not match /^[a-z0-9]{10}$/ in listSessions and activity', async () => {
    const invalidIds = ['short', 'bad_id_123', 'UPPERCASE1'];
    const validId = 'valid00001';

    await Promise.all([
      ...invalidIds.map((id) => tmux.newSession(id, tmpDir, ['bash', '-lc', 'sleep 30'])),
      tmux.newSession(validId, tmpDir, ['bash', '-lc', 'sleep 30']),
    ]);

    try {
      const listed = await tmux.listSessions();
      expect(listed).toEqual([validId]);

      const act = await tmux.activity();
      expect([...act.keys()]).toEqual([validId]);
    } finally {
      await Promise.all([
        ...invalidIds.map((id) => tmux.killSession(id).catch(() => {})),
        tmux.killSession(validId).catch(() => {}),
      ]);
    }
  });

  it('captures pane output and returns null for a missing session', async () => {
    expect(await tmux.capturePane('missing01')).toBeNull();

    const id = 'capture001';
    const marker = 'CAPTURE_MARKER_42';
    await tmux.newSession(id, tmpDir, ['bash', '-lc', `echo ${marker}; sleep 30`]);

    try {
      await waitFor(async () => {
        const pane = await tmux.capturePane(id, 30);
        return pane !== null && pane.includes(marker);
      });
      const captured = await tmux.capturePane(id);
      expect(captured).toContain(marker);
    } finally {
      await tmux.killSession(id).catch(() => {});
    }

    expect(await tmux.capturePane(id)).toBeNull();
  });
});
