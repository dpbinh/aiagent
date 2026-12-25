import { describe, expect, it } from 'vitest';
import { ExecError, run } from '../src/exec.js';

describe('exec.run', () => {
  it('captures stdout and stderr on success and passes stdin input', async () => {
    const res = await run(
      process.execPath,
      [
        '-e',
        'let d=""; process.stdin.on("data", c => d += c); process.stdin.on("end", () => { process.stdout.write("out:" + d); process.stderr.write("err:" + d); });',
      ],
      { input: 'hello' },
    );

    expect(res.stdout).toBe('out:hello');
    expect(res.stderr).toBe('err:hello');
  });

  it('throws ExecError with exit code and stderr on non-zero exit', async () => {
    await expect(
      run(process.execPath, ['-e', 'process.stderr.write("boom"); process.exit(7);']),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ExecError);
      const execErr = err as ExecError;
      expect(execErr.code).toBe(7);
      expect(execErr.stderr).toBe('boom');
      expect(execErr.timedOut).toBe(false);
      return true;
    });
  });

  it('kills process and sets timedOut=true when timeoutMs expires', async () => {
    await expect(
      run(process.execPath, ['-e', 'setTimeout(() => {}, 5000);'], {
        timeoutMs: 100,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ExecError);
      const execErr = err as ExecError;
      expect(execErr.timedOut).toBe(true);
      return true;
    });
  });

  it('kills process and sets aborted=true (timedOut=false) when signal aborts', async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);

    await expect(
      run(process.execPath, ['-e', 'setTimeout(() => {}, 5000);'], {
        signal: ac.signal,
        timeoutMs: 5000,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ExecError);
      const execErr = err as ExecError;
      expect(execErr.aborted).toBe(true);
      expect(execErr.timedOut).toBe(false);
      return true;
    });
  });

  it('does not invoke a shell (arguments with shell metacharacters are passed literally)', async () => {
    const res = await run(process.execPath, [
      '-e',
      'process.stdout.write(process.argv[1] ?? "")',
      '$(echo nope); rm -rf /',
    ]);
    expect(res.stdout).toBe('$(echo nope); rm -rf /');
  });
});
