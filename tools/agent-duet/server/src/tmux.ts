import { CHILD_ENV_DENYLIST } from './child-env.js';
import type { AppConfig } from './config.js';
import { ExecError, run } from './exec.js';
import { isValidSessionId } from './ids.js';

export type TmuxConfig = Pick<AppConfig, 'tmuxSocket' | 'tmuxConf'>;

const SESSION_PREFIX = 'agyweb-';
const TMUX_SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function assertValidSessionId(id: string): void {
  if (!TMUX_SESSION_ID_RE.test(id)) {
    throw new Error(`Invalid tmux session id: "${id}"`);
  }
}

function sessionName(id: string): string {
  assertValidSessionId(id);
  return `${SESSION_PREFIX}${id}`;
}

function exactTarget(id: string): string {
  return `=${sessionName(id)}`;
}

function isNoServerError(err: unknown): boolean {
  return (
    err instanceof ExecError &&
    /no server running|error connecting to/i.test(err.stderr)
  );
}

function isMissingSessionError(err: unknown): boolean {
  // A live server with zero sessions (we run with `exit-empty off`) reports
  // "no current target" instead of "can't find session".
  return (
    err instanceof ExecError &&
    /can't find session|session not found|no current target/i.test(err.stderr)
  );
}

export interface TmuxClient {
  newSession(
    id: string,
    cwd: string,
    command: string[],
    env?: Record<string, string>,
  ): Promise<void>;
  hasSession(id: string): Promise<boolean>;
  listSessions(): Promise<string[]>;
  killSession(id: string): Promise<void>;
  activity(): Promise<Map<string, number>>;
  attachArgs(id: string): { file: 'tmux'; args: string[] };
  /** Leaves copy-mode if the session's active pane is in it; resolves true when it was. */
  exitCopyMode(id: string): Promise<boolean>;
  /** Captures the bottom `lines` of the session's active pane; returns null if missing. */
  capturePane(id: string, lines?: number): Promise<string | null>;
  killServer(): Promise<void>;
}

/**
 * Creates a tmux wrapper bound to a dedicated socket (`-L <tmuxSocket>`) and config (`-f <tmuxConf>`).
 * Note: the first `newSession` starts the tmux server and loads `tmuxConf`; changing `tmuxConf`
 * later requires `tmux -L <tmuxSocket> kill-server` (or `killServer()`).
 */
export function createTmux(cfg: TmuxConfig): TmuxClient {
  const base = ['-L', cfg.tmuxSocket, '-f', cfg.tmuxConf];

  return {
    async newSession(
      id: string,
      cwd: string,
      command: string[],
      env: Record<string, string> = {},
    ): Promise<void> {
      if (command.length === 0) {
        throw new Error('tmux command must not be empty');
      }
      const name = sessionName(id);
      const envArgs: string[] = [];
      for (const [key, value] of Object.entries(env)) {
        if (CHILD_ENV_DENYLIST.has(key)) continue;
        if (!ENV_KEY_RE.test(key)) {
          throw new Error(`Invalid environment variable name: "${key}"`);
        }
        if (value.includes('\0')) {
          throw new Error(`Environment variable "${key}" contains NUL byte`);
        }
        envArgs.push('-e', `${key}=${value}`);
      }

      await run('tmux', [
        ...base,
        'new-session',
        '-d',
        '-s',
        name,
        '-c',
        cwd,
        '-x',
        '200',
        '-y',
        '50',
        ...envArgs,
        '--',
        ...command,
      ]);
    },

    async hasSession(id: string): Promise<boolean> {
      const target = exactTarget(id);
      try {
        await run('tmux', [...base, 'has-session', '-t', target]);
        return true;
      } catch (err) {
        if (isNoServerError(err) || isMissingSessionError(err)) {
          return false;
        }
        throw err;
      }
    },

    async listSessions(): Promise<string[]> {
      try {
        const { stdout } = await run('tmux', [
          ...base,
          'list-sessions',
          '-F',
          '#{session_name}',
        ]);
        const ids: string[] = [];
        for (const rawLine of stdout.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (line.startsWith(SESSION_PREFIX)) {
            const id = line.slice(SESSION_PREFIX.length);
            if (isValidSessionId(id)) {
              ids.push(id);
            }
          }
        }
        return ids;
      } catch (err) {
        if (isNoServerError(err)) {
          return [];
        }
        throw err;
      }
    },

    async killSession(id: string): Promise<void> {
      const target = exactTarget(id);
      try {
        await run('tmux', [...base, 'kill-session', '-t', target]);
      } catch (err) {
        if (isNoServerError(err) || isMissingSessionError(err)) {
          return;
        }
        throw err;
      }
    },

    async activity(): Promise<Map<string, number>> {
      const result = new Map<string, number>();
      try {
        const { stdout } = await run('tmux', [
          ...base,
          'list-windows',
          '-a',
          '-F',
          '#{session_name} #{window_activity}',
        ]);
        for (const rawLine of stdout.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          const parts = line.split(/\s+/);
          const name = parts[0];
          const secRaw = parts[1];
          if (!name || !secRaw || !name.startsWith(SESSION_PREFIX)) continue;

          const sec = Number(secRaw);
          if (!Number.isFinite(sec)) continue;

          const id = name.slice(SESSION_PREFIX.length);
          if (!isValidSessionId(id)) continue;
          const ms = sec * 1000;
          const prev = result.get(id) ?? 0;
          if (ms > prev) {
            result.set(id, ms);
          }
        }
        return result;
      } catch (err) {
        if (isNoServerError(err)) {
          return result;
        }
        throw err;
      }
    },

    attachArgs(id: string): { file: 'tmux'; args: string[] } {
      return {
        file: 'tmux',
        args: [...base, 'attach-session', '-t', exactTarget(id)],
      };
    },

    async exitCopyMode(id: string): Promise<boolean> {
      // `=name:` resolves to the session's active pane (a bare `=name` yields empty pane formats).
      const target = `${exactTarget(id)}:`;
      const { stdout } = await run('tmux', [
        ...base,
        'display-message',
        '-p',
        '-t',
        target,
        '#{pane_in_mode}',
      ]);
      if (stdout.trim() !== '1') {
        return false;
      }
      await run('tmux', [...base, 'send-keys', '-t', target, '-X', 'cancel']);
      return true;
    },

    async capturePane(id: string, lines = 30): Promise<string | null> {
      const target = `${exactTarget(id)}:`;
      try {
        const { stdout } = await run('tmux', [
          ...base,
          'capture-pane',
          '-p',
          '-t',
          target,
          '-S',
          `-${lines}`,
        ]);
        return stdout;
      } catch (err) {
        if (isNoServerError(err) || isMissingSessionError(err)) {
          return null;
        }
        throw err;
      }
    },

    async killServer(): Promise<void> {
      try {
        await run('tmux', [...base, 'kill-server']);
      } catch (err) {
        if (isNoServerError(err)) {
          return;
        }
        throw err;
      }
    },
  };
}
