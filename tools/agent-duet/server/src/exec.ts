import { execFile } from 'node:child_process';
import { childEnv } from './child-env.js';

const MAX_BUFFER_BYTES = 16 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  input?: string | Buffer;
  signal?: AbortSignal;
}

export interface RunResult {
  stdout: string;
  stderr: string;
}

export class ExecError extends Error {
  readonly code: number | string | null;
  readonly stderr: string;
  readonly stdout: string;
  readonly timedOut: boolean;
  readonly aborted: boolean;

  constructor(
    message: string,
    opts: {
      code: number | string | null;
      stderr: string;
      stdout?: string;
      timedOut: boolean;
      aborted?: boolean;
      cause?: unknown;
    },
  ) {
    super(message, { cause: opts.cause });
    this.name = 'ExecError';
    this.code = opts.code;
    this.stderr = opts.stderr;
    this.stdout = opts.stdout ?? '';
    this.timedOut = opts.timedOut;
    this.aborted = opts.aborted ?? false;
  }
}

/**
 * Executes a binary directly (never via a shell) with a bounded buffer and timeout.
 */
export function run(
  bin: string,
  args: string[],
  options: RunOptions = {},
): Promise<RunResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<RunResult>((resolve, reject) => {
    const child = execFile(
      bin,
      args,
      {
        cwd: options.cwd,
        env: options.env ?? childEnv(),
        timeout: timeoutMs,
        maxBuffer: MAX_BUFFER_BYTES,
        killSignal: 'SIGKILL',
        signal: options.signal,
        encoding: 'utf8',
        shell: false,
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve({ stdout: stdout ?? '', stderr: stderr ?? '' });
          return;
        }

        const execErr = err as NodeJS.ErrnoException & {
          killed?: boolean;
          signal?: NodeJS.Signals | null;
          code?: number | string | null;
        };
        const code = execErr.code ?? null;
        const aborted =
          Boolean(options.signal?.aborted) ||
          execErr.code === 'ABORT_ERR' ||
          execErr.name === 'AbortError';
        const timedOut =
          !aborted &&
          Boolean(execErr.killed) &&
          execErr.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';

        const message = aborted
          ? `Command aborted: ${bin}`
          : timedOut
            ? `Command timed out after ${timeoutMs}ms: ${bin}`
            : `Command failed (${String(code)}): ${bin}`;

        reject(
          new ExecError(message, {
            code,
            stderr: stderr ?? '',
            stdout: stdout ?? '',
            timedOut,
            aborted,
            cause: err,
          }),
        );
      },
    );

    if (options.input !== undefined && child.stdin) {
      child.stdin.end(options.input);
    }
  });
}
