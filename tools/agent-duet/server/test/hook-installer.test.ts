import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureHooksInstalled, HOOK_KEY } from '../src/hook-installer.js';

function runHookScript(
  scriptPath: string,
  stdin: string,
  env: NodeJS.ProcessEnv,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [scriptPath],
      { env },
      (err, stdout, stderr) => {
        if (err) {
          reject(err);
          return;
        }
        resolve({ stdout, stderr });
      },
    );
    child.stdin?.end(stdin);
  });
}

describe('hook-installer', () => {
  let tmpDir: string;
  let dataDir: string;
  let hooksJsonPath: string;
  let hookEventsDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-hook-installer-'));
    dataDir = path.join(tmpDir, 'data dir');
    hooksJsonPath = path.join(tmpDir, '.gemini', 'config', 'hooks.json');
    hookEventsDir = path.join(dataDir, 'hook-events');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('installs status-hook.mjs and hooks.json into an empty directory', async () => {
    const result = await ensureHooksInstalled({ dataDir, hooksJsonPath });

    expect(result.installed).toBe(true);
    expect(result.scriptPath).toBe(path.join(dataDir, 'bin', 'status-hook.mjs'));

    const stat = await fs.stat(result.scriptPath);
    expect(stat.mode & 0o111).not.toBe(0);

    const parsed = JSON.parse(await fs.readFile(hooksJsonPath, 'utf8'));
    const entry = parsed[HOOK_KEY];
    expect(entry).toBeDefined();

    for (const ev of ['SessionStart', 'PreInvocation', 'PostInvocation', 'Stop']) {
      expect(Array.isArray(entry[ev])).toBe(true);
      expect(entry[ev]).toHaveLength(1);
      expect(entry[ev][0].type).toBe('command');
      expect(entry[ev][0].timeout).toBe(5);
      expect(entry[ev][0].command).toContain(`"${result.scriptPath}"`);
    }

    for (const ev of ['PreToolUse', 'PostToolUse']) {
      expect(entry[ev]).toHaveLength(1);
      expect(entry[ev][0].matcher).toBe('*');
      expect(entry[ev][0].hooks).toHaveLength(1);
      expect(entry[ev][0].hooks[0].timeout).toBe(5);
      expect(entry[ev][0].hooks[0].command).toContain(`"${result.scriptPath}"`);
    }

    await expect(fs.access(`${hooksJsonPath}.bak`)).rejects.toThrow();
  });

  it('preserves unrelated hook keys, creates a one-time backup, and is idempotent', async () => {
    await fs.mkdir(path.dirname(hooksJsonPath), { recursive: true });
    const existing = {
      'user-custom-hook': {
        SessionStart: [{ type: 'command', command: 'echo hi', timeout: 5 }],
      },
    };
    await fs.writeFile(hooksJsonPath, JSON.stringify(existing, null, 2), 'utf8');

    const first = await ensureHooksInstalled({ dataDir, hooksJsonPath });
    expect(first.installed).toBe(true);

    const backup = JSON.parse(await fs.readFile(`${hooksJsonPath}.bak`, 'utf8'));
    expect(backup).toEqual(existing);

    const merged = JSON.parse(await fs.readFile(hooksJsonPath, 'utf8'));
    expect(merged['user-custom-hook']).toEqual(existing['user-custom-hook']);
    expect(merged[HOOK_KEY]).toBeDefined();

    const mtimeAfterFirst = (await fs.stat(hooksJsonPath)).mtimeMs;
    await new Promise((r) => setTimeout(r, 20));

    const second = await ensureHooksInstalled({ dataDir, hooksJsonPath });
    expect(second.installed).toBe(true);
    const mtimeAfterSecond = (await fs.stat(hooksJsonPath)).mtimeMs;
    expect(mtimeAfterSecond).toBe(mtimeAfterFirst);
  });

  it('refuses to overwrite malformed hooks.json', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fs.mkdir(path.dirname(hooksJsonPath), { recursive: true });
    const badContent = '{ not valid json';
    await fs.writeFile(hooksJsonPath, badContent, 'utf8');

    const result = await ensureHooksInstalled({ dataDir, hooksJsonPath });
    expect(result.installed).toBe(false);
    expect(warnSpy).toHaveBeenCalled();

    const after = await fs.readFile(hooksJsonPath, 'utf8');
    expect(after).toBe(badContent);
  });

  it('executes status-hook.mjs as a no-op when AGY_WEB_SESSION_ID is unset', async () => {
    const { scriptPath } = await ensureHooksInstalled({ dataDir, hooksJsonPath });
    const { stdout } = await runHookScript(
      scriptPath,
      JSON.stringify({ hookEventName: 'PreToolUse', toolCall: { name: 'bash' } }),
      { PATH: process.env.PATH ?? '', AGY_WEB_HOOK_DIR: hookEventsDir },
    );

    expect(stdout.trim()).toBe('{}');
    await expect(fs.access(hookEventsDir)).rejects.toThrow();
  });

  it('executes status-hook.mjs and atomically writes event JSON for valid sessions', async () => {
    const { scriptPath } = await ensureHooksInstalled({ dataDir, hooksJsonPath });
    const payload = {
      hookEventName: 'PreToolUse',
      toolCall: { name: 'run_command', id: 'call-123' },
      terminationReason: 'NO_TOOL_CALL',
      fullyIdle: false,
    };

    const { stdout } = await runHookScript(scriptPath, JSON.stringify(payload), {
      PATH: process.env.PATH ?? '',
      AGY_WEB_SESSION_ID: 'abc',
      AGY_WEB_HOOK_DIR: hookEventsDir,
    });

    expect(stdout.trim()).toBe('{}');
    const targetFile = path.join(hookEventsDir, 'abc.json');
    const written = JSON.parse(await fs.readFile(targetFile, 'utf8'));
    expect(written).toMatchObject({
      event: 'PreToolUse',
      toolName: 'run_command',
      toolCallId: 'call-123',
      terminationReason: 'NO_TOOL_CALL',
      fullyIdle: false,
    });
    expect(typeof written.at).toBe('number');
    expect(written.at).toBeGreaterThan(0);

    const files = await fs.readdir(hookEventsDir);
    expect(files).toEqual(['abc.json']);
  });

  it('rejects traversal AGY_WEB_SESSION_ID cleanly in status-hook.mjs', async () => {
    const { scriptPath } = await ensureHooksInstalled({ dataDir, hooksJsonPath });
    const { stdout } = await runHookScript(
      scriptPath,
      JSON.stringify({ hookEventName: 'PreToolUse', toolCall: { name: 'bash' } }),
      {
        PATH: process.env.PATH ?? '',
        AGY_WEB_SESSION_ID: '../escape',
        AGY_WEB_HOOK_DIR: hookEventsDir,
      },
    );

    expect(stdout.trim()).toBe('{}');
    await expect(fs.access(hookEventsDir)).rejects.toThrow();
    await expect(fs.access(path.join(dataDir, 'escape.json'))).rejects.toThrow();
  });
});
