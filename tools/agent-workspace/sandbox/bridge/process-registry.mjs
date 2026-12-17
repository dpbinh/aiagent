import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SESSION_ID_RE = /^[a-zA-Z0-9._-]+$/;

export class ProcessRegistry {
  /**
   * @param {object} options
   * @param {string} options.workspaceRoot
   */
  constructor({ workspaceRoot = process.env.WORKSPACE_ROOT || '/workspaces' } = {}) {
    this.workspaceRoot = path.resolve(workspaceRoot);
    /** @type {Map<string, { sessionId: string, pid: number, cwd: string, startedAt: string, proc: import('node:child_process').ChildProcess, exited: boolean, exitPromise: Promise<void> }>} */
    this.processes = new Map();
  }

  /**
   * Validates that cwd is an existing directory strictly inside workspaceRoot (after resolving symlinks).
   * @param {string} cwd
   * @returns {string} canonical resolved cwd path
   */
  validateCwd(cwd) {
    if (typeof cwd !== 'string' || cwd.trim().length === 0 || cwd.includes('\0')) {
      throw new Error('Invalid cwd: must be a non-empty string');
    }

    const normalizedRoot = this.workspaceRoot;
    const resolvedRoot = fs.existsSync(normalizedRoot)
      ? fs.realpathSync(normalizedRoot)
      : normalizedRoot;

    const candidate = path.resolve(cwd);
    const matchesNormalized =
      candidate === normalizedRoot || candidate.startsWith(normalizedRoot + path.sep);
    const matchesResolved =
      candidate === resolvedRoot || candidate.startsWith(resolvedRoot + path.sep);
    if (!matchesNormalized && !matchesResolved) {
      throw new Error(`Invalid cwd: path must be inside workspace root (${this.workspaceRoot})`);
    }

    let stats;
    try {
      stats = fs.statSync(candidate);
    } catch {
      throw new Error(`Invalid cwd: directory does not exist (${cwd})`);
    }

    if (!stats.isDirectory()) {
      throw new Error(`Invalid cwd: path is not a directory (${cwd})`);
    }

    const realCandidate = fs.realpathSync(candidate);
    if (realCandidate !== resolvedRoot && !realCandidate.startsWith(resolvedRoot + path.sep)) {
      throw new Error(`Invalid cwd: resolved path escapes workspace root (${this.workspaceRoot})`);
    }

    return realCandidate;
  }

  /**
   * Spawns a CLI process in its own process group (detached: true).
   * @param {string} sessionId
   * @param {object} opts
   * @param {string} opts.cwd
   * @param {string} opts.bin
   * @param {string[]} [opts.args]
   * @param {NodeJS.ProcessEnv} [opts.env]
   */
  spawn(sessionId, { cwd, bin, args = [], env = process.env }) {
    if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
      throw new Error('Invalid sessionId');
    }
    if (this.processes.has(sessionId)) {
      throw new Error(`Session already has an active process: ${sessionId}`);
    }

    const validatedCwd = this.validateCwd(cwd);

    const proc = spawn(bin, args, {
      cwd: validatedCwd,
      env,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let resolveExit;
    const exitPromise = new Promise((resolve) => {
      resolveExit = resolve;
    });

    let entry = null;
    const cleanup = () => {
      if (entry && !entry.exited) {
        entry.exited = true;
        this.processes.delete(sessionId);
        resolveExit();
      }
    };

    // Attach error listener immediately before checking proc.pid so ENOENT never crashes the process
    proc.once('error', cleanup);
    proc.once('exit', cleanup);

    if (!proc.pid) {
      resolveExit();
      throw new Error(`Failed to spawn process: ${bin}`);
    }

    entry = {
      sessionId,
      pid: proc.pid,
      cwd: validatedCwd,
      startedAt: new Date().toISOString(),
      proc,
      exited: false,
      exitPromise,
    };

    this.processes.set(sessionId, entry);
    return entry;
  }

  /**
   * @param {string} sessionId
   */
  get(sessionId) {
    return this.processes.get(sessionId);
  }

  size() {
    return this.processes.size;
  }

  list() {
    return Array.from(this.processes.values()).map(({ sessionId, pid, cwd, startedAt }) => ({
      sessionId,
      pid,
      cwd,
      startedAt,
    }));
  }

  /**
   * Safely terminates the entire process group (-pid): SIGTERM, then SIGKILL after graceMs.
   * @param {string} sessionId
   * @param {number} [graceMs=5000]
   * @returns {Promise<boolean>} true if a running process was found and signaled
   */
  async terminate(sessionId, graceMs = 5000) {
    const entry = this.processes.get(sessionId);
    if (!entry || entry.exited) {
      return false;
    }

    const pgid = -entry.pid;
    try {
      process.kill(pgid, 'SIGTERM');
    } catch (err) {
      if (err && err.code === 'ESRCH') {
        entry.exited = true;
        this.processes.delete(sessionId);
        return false;
      }
      // Fallback to direct pid if process group kill is unsupported
      try {
        process.kill(entry.pid, 'SIGTERM');
      } catch {
        // ignore if already gone
      }
    }

    let timer;
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(() => resolve('timeout'), graceMs);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
    });

    const outcome = await Promise.race([
      entry.exitPromise.then(() => 'exited'),
      timeoutPromise,
    ]);
    clearTimeout(timer);

    if (outcome === 'timeout' && !entry.exited) {
      try {
        process.kill(pgid, 'SIGKILL');
      } catch (err) {
        if (!err || err.code !== 'ESRCH') {
          try {
            process.kill(entry.pid, 'SIGKILL');
          } catch {
            // ignore
          }
        }
      }
      await Promise.race([
        entry.exitPromise,
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
      entry.exited = true;
      this.processes.delete(sessionId);
    }

    return true;
  }

  /**
   * Terminates all tracked process groups concurrently.
   * @param {number} [graceMs=5000]
   */
  async terminateAll(graceMs = 5000) {
    const ids = Array.from(this.processes.keys());
    await Promise.all(ids.map((id) => this.terminate(id, graceMs)));
  }
}
