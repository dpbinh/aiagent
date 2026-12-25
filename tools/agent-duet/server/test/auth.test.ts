import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/index.js';
import { extractSessionCookie } from './helpers.js';

describe('auth & rate limiting', () => {
  let tmpDir: string;
  let app: FastifyInstance;
  const password = 'correct-horse-battery-staple';

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-auth-test-'));
    const passwordHash = await bcrypt.hash(password, 8);
    const cfg = loadConfig({
      NODE_ENV: 'development',
      WORKSPACE_ROOT: path.join(tmpDir, 'workspace'),
      DATA_DIR: path.join(tmpDir, 'data'),
      APP_PASSWORD_HASH: passwordHash,
      SESSION_SECRET: 'a'.repeat(64),
      COOKIE_SECURE: 'false',
      TMUX_SOCKET: `agyweb-auth-test-${process.pid}`,
    });
    await fs.mkdir(cfg.workspaceRoot, { recursive: true });
    await fs.mkdir(cfg.dataDir, { recursive: true });

    app = await buildApp(cfg, {
      logger: false,
      failureDelayMs: 50,
    });
  });

  afterAll(async () => {
    await app?.close();
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('allows /api/health without authentication', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/health',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('rejects protected endpoints without a cookie', async () => {
    const sessionsRes = await app.inject({
      method: 'GET',
      url: '/api/sessions',
    });
    expect(sessionsRes.statusCode).toBe(401);

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
    });
    expect(meRes.statusCode).toBe(401);
  });

  it('logs in, sets HttpOnly SameSite=Strict cookie, accesses protected routes, and logs out', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password },
    });
    expect(loginRes.statusCode).toBe(204);

    const setCookieHeader = String(loginRes.headers['set-cookie']);
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain('SameSite=Strict');

    const cookie = extractSessionCookie(loginRes.headers);

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json()).toEqual({ authenticated: true });

    const sessionsRes = await app.inject({
      method: 'GET',
      url: '/api/sessions',
      headers: { cookie },
    });
    expect(sessionsRes.statusCode).toBe(200);
    expect(sessionsRes.json()).toEqual([]);

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    });
    expect(logoutRes.statusCode).toBe(204);

    const afterLogoutCookie = extractSessionCookie(logoutRes.headers);
    const meAfterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: afterLogoutCookie },
    });
    expect(meAfterLogout.statusCode).toBe(401);
  });

  it('returns 401 on wrong password and 429 on 6th failure for same IP', async () => {
    const ip = '203.0.113.10';

    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: ip,
        payload: { password: 'wrong-password' },
      });
      expect(res.statusCode).toBe(401);
    }

    const sixth = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: ip,
      payload: { password: 'wrong-password' },
    });
    expect(sixth.statusCode).toBe(429);
    const body = sixth.json() as { error: string; retryAfter: number };
    expect(body.error).toBe('rate_limited');
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);

    // Even the correct password is blocked while rate-limited
    const blockedValid = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: ip,
      payload: { password },
    });
    expect(blockedValid.statusCode).toBe(429);
  });

  it('resets failure count after a successful login from that IP', async () => {
    const ip = '203.0.113.11';

    for (let i = 0; i < 4; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: ip,
        payload: { password: 'wrong' },
      });
      expect(res.statusCode).toBe(401);
    }

    const okRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: ip,
      payload: { password },
    });
    expect(okRes.statusCode).toBe(204);

    // Should allow 5 more failures before locking out again
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: ip,
        payload: { password: 'wrong' },
      });
      expect(res.statusCode).toBe(401);
    }

    const locked = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: ip,
      payload: { password: 'wrong' },
    });
    expect(locked.statusCode).toBe(429);
  });

  it('caps concurrent wrong-password bursts at 5 bcrypt checks and ignores X-Forwarded-For when trustProxy=false', async () => {
    const compareSpy = vi.spyOn(bcrypt, 'compare');
    try {
      const ip = '203.0.113.50';
      const responses = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          app.inject({
            method: 'POST',
            url: '/api/auth/login',
            remoteAddress: ip,
            headers: {
              'x-forwarded-for': `198.51.100.${idx + 1}`,
            },
            payload: { password: 'wrong-password' },
          }),
        ),
      );

      const statuses = responses.map((r) => r.statusCode);
      expect(statuses.filter((s) => s === 401)).toHaveLength(5);
      expect(statuses.filter((s) => s === 429)).toHaveLength(5);
      expect(compareSpy.mock.calls.length).toBeLessThanOrEqual(5);

      // Subsequent attempt with a different X-Forwarded-For from the same peer IP must still be 429
      const followUp = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: ip,
        headers: {
          'x-forwarded-for': '198.51.100.250',
        },
        payload: { password: 'wrong-password' },
      });
      expect(followUp.statusCode).toBe(429);
    } finally {
      compareSpy.mockRestore();
    }
  });

  it('trusts exactly 1 X-Forwarded-For hop when TRUST_PROXY=1 and ignores spoofed earlier hops', async () => {
    const proxyHash = await bcrypt.hash(password, 8);
    const proxyCfg = loadConfig({
      NODE_ENV: 'production',
      WORKSPACE_ROOT: path.join(tmpDir, 'workspace'),
      DATA_DIR: path.join(tmpDir, 'data'),
      APP_PASSWORD_HASH: proxyHash,
      SESSION_SECRET: 'b'.repeat(64),
      COOKIE_SECURE: 'false',
      TRUST_PROXY: '1',
      TMUX_SOCKET: `agyweb-auth-proxy-test-${process.pid}`,
    });
    const proxyApp = await buildApp(proxyCfg, { logger: false, failureDelayMs: 1 });
    try {
      const realClientIp = '198.51.100.77';
      for (let i = 0; i < 5; i++) {
        const res = await proxyApp.inject({
          method: 'POST',
          url: '/api/auth/login',
          remoteAddress: '172.18.0.2',
          headers: {
            // Spoofed leftmost IP changes each attempt, rightmost IP added by Caddy stays constant
            'x-forwarded-for': `203.0.113.${i + 1}, ${realClientIp}`,
          },
          payload: { password: 'wrong-password' },
        });
        expect(res.statusCode).toBe(401);
      }

      const sixth = await proxyApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: '172.18.0.2',
        headers: {
          'x-forwarded-for': `203.0.113.99, ${realClientIp}`,
        },
        payload: { password: 'wrong-password' },
      });
      expect(sixth.statusCode).toBe(429);

      // A different real client IP behind the same proxy is not rate-limited
      const otherClient = await proxyApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: '172.18.0.2',
        headers: {
          'x-forwarded-for': '198.51.100.88',
        },
        payload: { password },
      });
      expect(otherClient.statusCode).toBe(204);
    } finally {
      await proxyApp.close();
    }
  });

  it('enforces auth and same-origin CSWSH protection on /ws/events', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '203.0.113.12',
      payload: { password },
    });
    const cookie = extractSessionCookie(loginRes.headers);

    await expect(
      app.injectWS('/ws/events', {
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
        },
      }),
    ).rejects.toThrow(/401/);

    await expect(
      app.injectWS('/ws/events', {
        headers: {
          cookie,
          host: 'localhost:3000',
          origin: 'https://evil.example',
        },
      }),
    ).rejects.toThrow(/403/);

    const ws = await app.injectWS('/ws/events', {
      headers: {
        cookie,
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
      },
    });

    const firstMsg = await new Promise<string>((resolve) => {
      ws.once('message', (data) => resolve(data.toString()));
    });
    expect(JSON.parse(firstMsg)).toEqual({ type: 'sessions', sessions: [], maxSessions: 10 });
    ws.close();
  });
});
