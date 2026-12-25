import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureDirs, loadConfig } from '../src/config.js';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

describe('config', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('provides safe development defaults with warnings', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cfg = loadConfig({ NODE_ENV: 'development' });

    expect(Object.isFrozen(cfg)).toBe(true);
    expect(cfg.port).toBe(3000);
    expect(cfg.host).toBe('0.0.0.0');
    expect(cfg.logLevel).toBe('info');
    expect(cfg.webDist).toBe(path.resolve(REPO_ROOT, 'web/dist'));
    expect(cfg.maxSessions).toBe(10);
    expect(cfg.tmuxSocket).toBe('agyweb');
    expect(cfg.cookieSecure).toBe(false);
    expect(cfg.trustProxy).toBe(false);
    expect(bcrypt.compareSync('dev', cfg.passwordHash)).toBe(true);
    expect(cfg.sessionSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('throws in production when required secrets are missing', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/APP_PASSWORD_HASH/);
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        APP_PASSWORD_HASH: '$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234',
      }),
    ).toThrow(/SESSION_SECRET/);
  });

  it('validates SESSION_SECRET and numeric env vars', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'development',
        SESSION_SECRET: 'short',
      }),
    ).toThrow(/SESSION_SECRET/);

    expect(() =>
      loadConfig({
        NODE_ENV: 'development',
        PORT: 'abc',
      }),
    ).toThrow(/PORT/);

    expect(() =>
      loadConfig({
        NODE_ENV: 'development',
        TRUST_PROXY: 'abc',
      }),
    ).toThrow(/TRUST_PROXY/);
  });

  it('defaults trustProxy to false in production unless TRUST_PROXY is explicitly set', () => {
    const baseProd = {
      NODE_ENV: 'production',
      APP_PASSWORD_HASH: '$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234',
      SESSION_SECRET: 'a'.repeat(64),
    };

    expect(loadConfig(baseProd).trustProxy).toBe(false);
    expect(loadConfig({ ...baseProd, TRUST_PROXY: 'false' }).trustProxy).toBe(false);
    expect(loadConfig({ ...baseProd, TRUST_PROXY: '0' }).trustProxy).toBe(false);
    expect(loadConfig({ ...baseProd, TRUST_PROXY: '1' }).trustProxy).toBe(1);
    expect(loadConfig({ ...baseProd, TRUST_PROXY: 'true' }).trustProxy).toBe(1);
    expect(loadConfig({ ...baseProd, TRUST_PROXY: '2' }).trustProxy).toBe(2);
  });

  it('creates workspaceRoot and dataDir via ensureDirs', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-config-'));
    try {
      const cfg = loadConfig({
        NODE_ENV: 'development',
        WORKSPACE_ROOT: path.join(tmpDir, 'ws'),
        DATA_DIR: path.join(tmpDir, 'data'),
        APP_PASSWORD_HASH: '$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234',
        SESSION_SECRET: 'a'.repeat(64),
      });

      await ensureDirs(cfg);
      const wsStat = await fs.stat(cfg.workspaceRoot);
      const dataStat = await fs.stat(cfg.dataDir);
      expect(wsStat.isDirectory()).toBe(true);
      expect(dataStat.isDirectory()).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('resolves dev defaults relative to repo root regardless of process.cwd() and reads LOG_LEVEL and WEB_DIST', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(process, 'cwd').mockReturnValue('/tmp/unrelated-cwd');

    const devCfg = loadConfig({ NODE_ENV: 'development' });
    expect(devCfg.workspaceRoot).toBe(path.resolve(REPO_ROOT, '.data/workspace'));
    expect(devCfg.tmuxConf).toBe(path.resolve(REPO_ROOT, 'docker/tmux.conf'));
    expect(devCfg.webDist).toBe(path.resolve(REPO_ROOT, 'web/dist'));
    expect(devCfg.logLevel).toBe('info');

    const customCfg = loadConfig({
      NODE_ENV: 'development',
      LOG_LEVEL: 'debug',
      WEB_DIST: './custom-dist',
    });
    expect(customCfg.logLevel).toBe('debug');
    expect(customCfg.webDist).toBe(path.resolve('/tmp/unrelated-cwd', 'custom-dist'));
  });
});
