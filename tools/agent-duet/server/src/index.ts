import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ApiError } from '@agy-web/shared';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { type ActivityService, createActivityService } from './activity.js';
import { type AgyClient, createAgyClient } from './agy.js';
import { isApiOrWsPath, registerAuth, type RegisterAuthOptions } from './auth.js';
import { type AppConfig, ensureDirs, loadConfig, type TrustProxyConfig } from './config.js';
import { type PrepareCwdDeps, registerDirsRoutes } from './dirs.js';
import { registerFilesRoutes } from './files.js';
import { ensureHooksInstalled } from './hook-installer.js';
import { HttpError, mapPathError } from './http-error.js';
import { PathError } from './path-guard.js';
import { createSessionsService, type SessionsService } from './sessions.js';
import { createWorkStatusService, type WorkStatusService } from './status.js';
import { SessionStore } from './store.js';
import { createTmux, type TmuxClient } from './tmux.js';
import { createWsBridgeService, type WsBridgeService } from './ws.js';

const BODY_LIMIT_BYTES = 1024 * 1024;

export interface AppDeps extends PrepareCwdDeps, RegisterAuthOptions {
  tmux?: TmuxClient;
  agy?: AgyClient;
  store?: SessionStore;
  status?: WorkStatusService;
  detectIntervals?: readonly number[];
  uploadMaxBytes?: number;
  logger?: boolean | { level: string };
}

export interface AppContext {
  store: SessionStore;
  tmux: TmuxClient;
  agy: AgyClient;
  activity: ActivityService;
  sessions: SessionsService;
  ws: WsBridgeService;
  status: WorkStatusService;
}

declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
  }
}

function toFastifyTrustProxy(
  trustProxy: TrustProxyConfig,
): boolean | ((address: string, hop: number) => boolean) {
  if (typeof trustProxy === 'number') {
    return (_address, hop) => hop < trustProxy;
  }
  return trustProxy;
}

function getErrorStatusCode(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'statusCode' in err && typeof err.statusCode === 'number') {
    return err.statusCode;
  }
  return undefined;
}

function getErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return undefined;
}

export async function buildApp(
  config: AppConfig,
  deps: AppDeps = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: toFastifyTrustProxy(config.trustProxy),
    bodyLimit: BODY_LIMIT_BYTES,
    logger: deps.logger ?? { level: config.logLevel },
  });

  await app.register(fastifyWebsocket);
  await app.register(fastifyMultipart, {
    limits: {
      fileSize: deps.uploadMaxBytes ?? config.uploadMaxMb * 1024 * 1024,
      files: 20,
    },
  });
  await registerAuth(app, config, { failureDelayMs: deps.failureDelayMs });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof PathError) {
      const httpErr = mapPathError(err);
      return reply.code(httpErr.statusCode).send(httpErr.toApiError());
    }

    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send(err.toApiError());
    }

    const statusCode = getErrorStatusCode(err);
    if (
      err instanceof app.multipartErrors.RequestFileTooLargeError ||
      err instanceof app.multipartErrors.FilesLimitError ||
      err instanceof app.multipartErrors.FieldsLimitError ||
      err instanceof app.multipartErrors.PartsLimitError ||
      statusCode === 413
    ) {
      return reply.code(413).send({
        error: 'file_too_large',
        message: 'Uploaded file exceeds the maximum allowed size',
      } satisfies ApiError);
    }

    if (err instanceof app.multipartErrors.InvalidMultipartContentTypeError) {
      return reply.code(400).send({
        error: 'invalid_multipart',
        message: err.message,
      } satisfies ApiError);
    }

    if (err && typeof err === 'object' && 'validation' in err && err.validation) {
      return reply.code(400).send({
        error: 'validation_error',
        message: err instanceof Error ? err.message : 'Validation failed',
      } satisfies ApiError);
    }

    if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({
        error: getErrorCode(err) ?? 'bad_request',
        message: err instanceof Error ? err.message : 'Bad request',
      } satisfies ApiError);
    }

    request.log.error(err);
    return reply.code(500).send({
      error: 'internal_error',
      message: 'Internal server error',
    } satisfies ApiError);
  });

  app.get('/api/health', async () => ({ ok: true }));

  const store = deps.store ?? new SessionStore(path.join(config.dataDir, 'sessions.json'));
  await store.load();

  const tmux = deps.tmux ?? createTmux(config);
  const agy = deps.agy ?? createAgyClient(config);
  let sessions!: SessionsService;
  let activity!: ActivityService;
  const status =
    deps.status ??
    createWorkStatusService({
      eventsDir: config.hookEventsDir,
      capturePane: (id, lines) => tmux.capturePane(id, lines),
      onChange: (sessionId, workState, at) => {
        activity.broadcast({ type: 'status', sessionId, workState, at });
      },
      getStartedAt: (id) => {
        const raw = store.get(id)?.lastStartedAt;
        if (!raw) return undefined;
        const ms = Date.parse(raw);
        return Number.isFinite(ms) ? ms : undefined;
      },
    });
  activity = createActivityService({
    tmux,
    reconcile: () => sessions.reconcile(),
    maxSessions: config.maxSessions,
    status,
    getStartedAtMap: () => {
      const map = new Map<string, number>();
      for (const meta of store.list()) {
        const ms = Date.parse(meta.lastStartedAt);
        if (Number.isFinite(ms)) {
          map.set(meta.id, ms);
        }
      }
      return map;
    },
  });
  const ws = createWsBridgeService({ config, tmux, activity });
  sessions = createSessionsService({
    config,
    store,
    tmux,
    agy,
    activity,
    status,
    validateGitUrl: deps.validateGitUrl,
    detectIntervals: deps.detectIntervals,
  });

  app.decorate('ctx', {
    store,
    tmux,
    agy,
    activity,
    sessions,
    ws,
    status,
  });

  sessions.registerRoutes(app);
  registerDirsRoutes(app, config);
  registerFilesRoutes(app, { config, store });
  activity.registerRoutes(app);
  ws.registerRoutes(app);

  if (config.nodeEnv === 'production') {
    if (fs.existsSync(config.webDist)) {
      await app.register(fastifyStatic, {
        root: config.webDist,
        prefix: '/',
        wildcard: false,
      });

      app.setNotFoundHandler((request, reply) => {
        if (request.method === 'GET' && !isApiOrWsPath(request.url)) {
          return reply.sendFile('index.html');
        }
        return reply.code(404).send({
          error: 'not_found',
          message: 'Route not found',
        } satisfies ApiError);
      });
    }
  }

  app.addHook('onClose', async () => {
    status.stop();
    activity.stop();
    sessions.abortAllDetectors();
    ws.closeAll();
  });

  return app;
}

async function main(): Promise<void> {
  const config = loadConfig();
  await ensureDirs(config);

  if (!config.disableHookInstall) {
    try {
      await ensureHooksInstalled({
        dataDir: config.dataDir,
        hooksJsonPath: config.hooksJsonPath,
      });
    } catch (err) {
      console.warn(
        '[hooks] failed to install status hook:',
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  const app = await buildApp(config);
  await app.ctx.sessions.reconcile();
  app.ctx.status.start();
  app.ctx.activity.start();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'shutting down gracefully (keeping tmux sessions alive)');
    try {
      await app.close();
    } catch (err) {
      app.log.error(err, 'error during shutdown');
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.port, host: config.host });
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[server] fatal startup error:', err);
    process.exit(1);
  });
}
