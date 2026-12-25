import type { ApiError } from '@agy-web/shared';
import bcrypt from 'bcryptjs';
import fastifySecureSession from '@fastify/secure-session';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from './config.js';

const COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;
const FAILURE_DELAY_MS = 300;
const RATE_LIMIT_MAX_FAILURES = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_PRUNE_MS = 5 * 60 * 1000;

interface AuthSessionData {
  at: number;
}

declare module '@fastify/secure-session' {
  interface SessionData {
    auth?: AuthSessionData;
  }
}

interface FailureEntry {
  count: number;
  resetAt: number;
}

function getAuthSession(request: FastifyRequest): AuthSessionData | undefined {
  const raw = request.session?.get('auth');
  if (raw && typeof raw.at === 'number') {
    return raw;
  }
  return undefined;
}

function setAuthSession(request: FastifyRequest, data: AuthSessionData): void {
  request.session.set('auth', data);
}

export function isAuthenticated(request: FastifyRequest): boolean {
  return getAuthSession(request) !== undefined;
}

export function isSameOrigin(request: FastifyRequest): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (typeof origin !== 'string' || typeof host !== 'string' || !origin || !host) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  return parsed.host.toLowerCase() === host.toLowerCase();
}

/**
 * Returns true if a WebSocket upgrade request has a valid auth cookie and matching Origin/Host.
 */
export function isWsAllowed(request: FastifyRequest): boolean {
  return isAuthenticated(request) && isSameOrigin(request);
}

/**
 * Validates WebSocket upgrade requests: requires a valid auth session cookie
 * and matching Origin/Host headers (CSWSH protection).
 */
export async function assertWsAllowed(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!isAuthenticated(request)) {
    return reply.code(401).send({
      error: 'unauthorized',
      message: 'Authentication required',
    } satisfies ApiError);
  }
  if (!isSameOrigin(request)) {
    return reply.code(403).send({
      error: 'forbidden',
      message: 'WebSocket origin mismatch',
    } satisfies ApiError);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isApiOrWsPath(rawUrl: string): boolean {
  const pathOnly = rawUrl.split('?')[0] ?? '/';
  return (
    pathOnly === '/api' ||
    pathOnly.startsWith('/api/') ||
    pathOnly === '/ws' ||
    pathOnly.startsWith('/ws/')
  );
}

function isPublicPath(rawUrl: string): boolean {
  const pathOnly = rawUrl.split('?')[0] ?? '/';
  if (pathOnly === '/api/health' || pathOnly === '/api/auth/login') {
    return true;
  }
  return !isApiOrWsPath(pathOnly);
}

export interface RegisterAuthOptions {
  failureDelayMs?: number;
}

export async function registerAuth(
  app: FastifyInstance,
  cfg: AppConfig,
  options: RegisterAuthOptions = {},
): Promise<void> {
  const failureDelayMs = options.failureDelayMs ?? FAILURE_DELAY_MS;
  const key = Buffer.from(cfg.sessionSecret, 'hex').subarray(0, 32);

  await app.register(fastifySecureSession, {
    key,
    expiry: COOKIE_MAX_AGE_SEC,
    cookie: {
      path: '/',
      httpOnly: true,
      secure: cfg.cookieSecure,
      sameSite: 'strict',
      maxAge: COOKIE_MAX_AGE_SEC,
    },
  });

  const failures = new Map<string, FailureEntry>();

  const pruneTimer = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of failures.entries()) {
      if (now >= entry.resetAt) {
        failures.delete(ip);
      }
    }
  }, RATE_LIMIT_PRUNE_MS);
  pruneTimer.unref();

  app.addHook('onClose', async () => {
    clearInterval(pruneTimer);
    failures.clear();
  });

  app.addHook('onRequest', async (request, reply) => {
    if (isPublicPath(request.url)) {
      return;
    }
    const pathOnly = request.url.split('?')[0] ?? '/';
    // Let /ws/sessions/:id upgrade so the WS handler can close with 4401 (distinguishable from 1006 in browsers).
    if (request.ws && /^\/ws\/sessions\/[^/]+$/.test(pathOnly)) {
      return;
    }
    if (!isAuthenticated(request)) {
      return reply.code(401).send({
        error: 'unauthorized',
        message: 'Authentication required',
      } satisfies ApiError);
    }
  });

  app.post<{ Body: { password?: unknown } }>(
    '/api/auth/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['password'],
          properties: {
            password: { type: 'string' },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const ip = request.ip;
      const now = Date.now();
      const existing = failures.get(ip);

      if (existing && now < existing.resetAt && existing.count >= RATE_LIMIT_MAX_FAILURES) {
        const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
        reply.header('Retry-After', String(retryAfter));
        return reply.code(429).send({
          error: 'rate_limited',
          message: 'Too many failed login attempts. Try again later.',
          retryAfter,
        } satisfies ApiError);
      }

      // Reserve slot synchronously before awaiting bcrypt so concurrent bursts cannot exceed 5 attempts.
      let entry: FailureEntry;
      if (!existing || now >= existing.resetAt) {
        entry = { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS };
        failures.set(ip, entry);
      } else {
        existing.count += 1;
        entry = existing;
      }

      const started = Date.now();
      const password = typeof request.body.password === 'string' ? request.body.password : '';
      let valid = false;
      try {
        valid = password.length > 0 && (await bcrypt.compare(password, cfg.passwordHash));
      } catch (err) {
        entry.count -= 1;
        if (entry.count <= 0 && failures.get(ip) === entry) {
          failures.delete(ip);
        }
        throw err;
      }

      if (!valid) {
        const elapsed = Date.now() - started;
        if (elapsed < failureDelayMs) {
          await sleep(failureDelayMs - elapsed);
        }

        return reply.code(401).send({
          error: 'invalid_credentials',
          message: 'Invalid password',
        } satisfies ApiError);
      }

      if (failures.get(ip) === entry) {
        failures.delete(ip);
      }
      setAuthSession(request, { at: Date.now() });
      return reply.code(204).send();
    },
  );

  app.post('/api/auth/logout', async (request, reply) => {
    request.session.delete();
    return reply.code(204).send();
  });

  app.get('/api/auth/me', async (_request, reply) => {
    return reply.code(200).send({ authenticated: true });
  });
}
