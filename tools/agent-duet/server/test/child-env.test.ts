import { afterEach, describe, expect, it } from 'vitest';
import { childEnv } from '../src/child-env.js';
import { run } from '../src/exec.js';

describe('childEnv', () => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevHash = process.env.APP_PASSWORD_HASH;
  const prevGh = process.env.GH_TOKEN;

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;

    if (prevHash === undefined) delete process.env.APP_PASSWORD_HASH;
    else process.env.APP_PASSWORD_HASH = prevHash;

    if (prevGh === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = prevGh;
  });

  it('strips server-only secrets while preserving git and normal env vars', () => {
    const result = childEnv(
      {
        TERM: 'xterm-256color',
        SESSION_SECRET: 'extra-secret',
        APP_PASSWORD_HASH: 'extra-hash',
      },
      {
        PATH: '/usr/bin',
        GH_TOKEN: 'ghp_testtoken123',
        GIT_AUTHOR_NAME: 'Agent',
        GIT_AUTHOR_EMAIL: 'agent@example.com',
        SESSION_SECRET: 'base-secret',
        APP_PASSWORD_HASH: 'base-hash',
      },
    );

    expect(result.SESSION_SECRET).toBeUndefined();
    expect(result.APP_PASSWORD_HASH).toBeUndefined();
    expect(result.PATH).toBe('/usr/bin');
    expect(result.GH_TOKEN).toBe('ghp_testtoken123');
    expect(result.GIT_AUTHOR_NAME).toBe('Agent');
    expect(result.GIT_AUTHOR_EMAIL).toBe('agent@example.com');
    expect(result.TERM).toBe('xterm-256color');
  });

  it('strips secrets by default in exec.run when env option is omitted', async () => {
    process.env.SESSION_SECRET = 'leak-check-secret-' + '0'.repeat(46);
    process.env.APP_PASSWORD_HASH = '$2b$10$leakcheckhash';
    process.env.GH_TOKEN = 'ghp_keepme';

    const { stdout } = await run(process.execPath, [
      '-e',
      'process.stdout.write(JSON.stringify({ sec: process.env.SESSION_SECRET ?? null, hash: process.env.APP_PASSWORD_HASH ?? null, gh: process.env.GH_TOKEN ?? null }))',
    ]);

    expect(JSON.parse(stdout)).toEqual({
      sec: null,
      hash: null,
      gh: 'ghp_keepme',
    });
  });
});
