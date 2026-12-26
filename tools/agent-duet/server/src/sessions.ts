import fs from 'node:fs/promises';
import type {
  CreateSessionRequest,
  Session,
  SessionMeta,
  SessionMode,
  SessionStatus,
  UpdateSessionRequest,
  WorkState,
} from '@agy-web/shared';
import type { FastifyInstance } from 'fastify';
import type { ActivityService } from './activity.js';
import { type AgyClient, buildAgyArgs, buildLaunchCommand } from './agy.js';
import type { AppConfig } from './config.js';
import { prepareCwd, type PrepareCwdDeps } from './dirs.js';
import { HttpError, mapPathError } from './http-error.js';
import { SESSION_ID_PARAM_SCHEMA } from './ids.js';
import { PathError, resolveExisting } from './path-guard.js';
import type { WorkStatusService } from './status.js';
import { newId, type SessionStore } from './store.js';
import type { TmuxClient } from './tmux.js';

const CREATE_SESSION_BODY_SCHEMA = {
  type: 'object',
  required: ['name', 'dirMode', 'path', 'mode'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 60 },
    dirMode: { type: 'string', enum: ['existing', 'new', 'clone'] },
    path: { type: 'string' },
    gitUrl: { type: 'string' },
    model: { type: 'string' },
    mode: { type: 'string', enum: ['default', 'auto', 'plan', 'skip-permissions'] },
    conversationId: { type: 'string' },
  },
  additionalProperties: false,
} as const;

const UPDATE_SESSION_BODY_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 60 },
    view: { type: 'string', enum: ['open', 'detached'] },
    order: { type: 'number' },
  },
  additionalProperties: false,
} as const;

export interface SessionsServiceDeps extends PrepareCwdDeps {
  config: AppConfig;
  store: SessionStore;
  tmux: TmuxClient;
  agy: AgyClient;
  activity: ActivityService;
  status?: WorkStatusService;
  detectIntervals?: readonly number[];
}

export interface SessionsService {
  reconcile(): Promise<Session[]>;
  abortAllDetectors(): void;
  registerRoutes(app: FastifyInstance): void;
}

function toSession(
  meta: SessionMeta,
  isLive: boolean,
  activityAt: number | undefined,
  workStatus?: { workState: WorkState; at: number },
): Session {
  const status: SessionStatus = isLive ? meta.view : 'stopped';
  const base: Session =
    activityAt !== undefined ? { ...meta, status, activityAt } : { ...meta, status };
  if (isLive && workStatus !== undefined) {
    return {
      ...base,
      workState: workStatus.workState,
      workStateAt: workStatus.at,
    };
  }
  return base;
}

export function createSessionsService(deps: SessionsServiceDeps): SessionsService {
  const { config, store, tmux, agy, activity, status, detectIntervals } = deps;
  const detectors = new Map<string, AbortController>();
  let lifecycleChain: Promise<void> = Promise.resolve();
  let reconcileInFlight: Promise<Session[]> | undefined;

  function withLifecycleLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = lifecycleChain.then(fn, fn);
    lifecycleChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function runReconcile(): Promise<Session[]> {
    const liveIds = await tmux.listSessions();
    const liveSet = new Set(liveIds);
    const known = new Set(store.list().map((s) => s.id));

    for (const id of liveIds) {
      if (!known.has(id)) {
        const now = new Date().toISOString();
        await store
          .create({
            id,
            name: id,
            cwd: config.workspaceRoot,
            mode: 'default',
            view: 'detached',
            order: store.nextOrder(),
            createdAt: now,
            lastStartedAt: now,
          })
          .catch(() => {
            // Ignore duplicate if created concurrently
          });
      }
    }

    return store.list().map((meta) =>
      toSession(
        meta,
        liveSet.has(meta.id),
        activity.getActivityAt(meta.id),
        status?.get(meta.id),
      ),
    );
  }

  function reconcile(): Promise<Session[]> {
    if (reconcileInFlight) {
      return reconcileInFlight;
    }
    const p = withLifecycleLock(runReconcile).finally(() => {
      reconcileInFlight = undefined;
    });
    reconcileInFlight = p;
    return p;
  }

  async function broadcastSessionsLocked(): Promise<void> {
    const sessions = await runReconcile();
    activity.broadcast({ type: 'sessions', sessions });
  }

  function startDetector(id: string, beforeIds: Set<string>): void {
    const prev = detectors.get(id);
    if (prev) prev.abort();

    const ac = new AbortController();
    detectors.set(id, ac);

    void agy
      .detectNewConversation(beforeIds, {
        signal: ac.signal,
        ...(detectIntervals ? { intervals: detectIntervals } : {}),
      })
      .then(async (foundId) => {
        if (detectors.get(id) === ac) {
          detectors.delete(id);
        }
        if (!foundId || ac.signal.aborted) return;
        await withLifecycleLock(async () => {
          if (ac.signal.aborted) return;
          const current = store.get(id);
          if (!current || current.conversationId) return;
          await store.update(id, { conversationId: foundId });
          await broadcastSessionsLocked();
        });
      })
      .catch((err) => {
        if (detectors.get(id) === ac) {
          detectors.delete(id);
        }
        console.warn(
          `[sessions] conversation detector failed for ${id}:`,
          err instanceof Error ? err.message : err,
        );
      });
  }

  function abortDetector(id: string): void {
    const ac = detectors.get(id);
    if (ac) {
      ac.abort();
      detectors.delete(id);
    }
  }

  function abortAllDetectors(): void {
    for (const ac of detectors.values()) {
      ac.abort();
    }
    detectors.clear();
  }

  interface LaunchSessionOptions {
    id: string;
    cwd: string;
    model?: string;
    mode: SessionMode;
    conversationId?: string;
    reserve?: () => Promise<SessionMeta>;
    onLaunched?: () => Promise<SessionMeta | undefined>;
    onRollback?: () => Promise<void>;
  }

  /**
   * Shared session launch sequence for create and restart. Must run under `withLifecycleLock`.
   */
  async function launchSession(opts: LaunchSessionOptions): Promise<SessionMeta | undefined> {
    let agyArgs: string[];
    try {
      agyArgs = buildAgyArgs({
        model: opts.model,
        mode: opts.mode,
        conversationId: opts.conversationId,
      });
    } catch (err) {
      throw new HttpError(
        400,
        'invalid_agy_args',
        err instanceof Error ? err.message : String(err),
      );
    }

    const live = await tmux.listSessions();
    if (live.length >= config.maxSessions) {
      throw new HttpError(
        409,
        'max_sessions',
        `Maximum number of running sessions (${config.maxSessions}) reached`,
      );
    }

    let beforeIds: Set<string> | undefined;
    if (!opts.conversationId) {
      beforeIds = await agy.snapshotConversationIds().catch(() => undefined);
    }

    let meta = opts.reserve ? await opts.reserve() : undefined;
    let tmuxCreated = false;

    try {
      await status?.clearSession(opts.id);
      await tmux.newSession(opts.id, opts.cwd, buildLaunchCommand(agyArgs), {
        AGY_BIN: config.agyBin,
        AGY_WEB_SESSION_ID: opts.id,
        AGY_WEB_HOOK_DIR: config.hookEventsDir,
      });
      tmuxCreated = true;

      if (opts.onLaunched) {
        meta = await opts.onLaunched();
      }

      if (beforeIds) {
        startDetector(opts.id, beforeIds);
      }

      await broadcastSessionsLocked();
      return meta;
    } catch (err) {
      abortDetector(opts.id);
      if (tmuxCreated) {
        await tmux.killSession(opts.id).catch(() => {});
      }
      if (opts.onRollback) {
        await opts.onRollback().catch(() => {});
      }
      throw err;
    }
  }

  function registerRoutes(app: FastifyInstance): void {
    app.get('/api/sessions', async (_request, reply) => {
      const sessions = await reconcile();
      return reply
        .code(200)
        .header('X-Max-Sessions', String(config.maxSessions))
        .send(sessions);
    });

    app.post<{ Body: CreateSessionRequest }>(
      '/api/sessions',
      {
        schema: {
          body: CREATE_SESSION_BODY_SCHEMA,
        },
      },
      async (request, reply) => {
        const body = request.body;
        const trimmedName = body.name.trim();
        if (trimmedName.length < 1 || trimmedName.length > 60) {
          throw new HttpError(400, 'invalid_name', 'Session name must be 1..60 characters');
        }

        const model = body.model?.trim() || undefined;
        const conversationId = body.conversationId?.trim() || undefined;

        try {
          buildAgyArgs({
            model,
            mode: body.mode,
            conversationId,
          });
        } catch (err) {
          throw new HttpError(
            400,
            'invalid_agy_args',
            err instanceof Error ? err.message : String(err),
          );
        }

        const preLive = await tmux.listSessions();
        if (preLive.length >= config.maxSessions) {
          throw new HttpError(
            409,
            'max_sessions',
            `Maximum number of running sessions (${config.maxSessions}) reached`,
          );
        }

        const ac = new AbortController();
        const onReplyClose = () => {
          if (!reply.raw.writableFinished) {
            ac.abort();
          }
        };
        const onReqAborted = () => {
          ac.abort();
        };
        reply.raw.on('close', onReplyClose);
        request.raw.on('aborted', onReqAborted);

        let cwd: string;
        try {
          cwd = await prepareCwd(config, body, {
            validateGitUrl: deps.validateGitUrl,
            signal: ac.signal,
          });
        } finally {
          reply.raw.off('close', onReplyClose);
          request.raw.off('aborted', onReqAborted);
        }

        if (ac.signal.aborted) {
          if (body.dirMode === 'new' || body.dirMode === 'clone') {
            await fs.rm(cwd, { recursive: true, force: true }).catch(() => {});
          }
          throw new HttpError(499, 'request_aborted', 'Request aborted');
        }

        try {
          const created = await withLifecycleLock(async () => {
            const id = newId();
            const meta = await launchSession({
              id,
              cwd,
              model,
              mode: body.mode,
              conversationId,
              reserve: () => {
                const now = new Date().toISOString();
                return store.create({
                  id,
                  name: trimmedName,
                  cwd,
                  ...(model ? { model } : {}),
                  mode: body.mode,
                  ...(conversationId ? { conversationId } : {}),
                  view: 'open',
                  order: store.nextOrder(),
                  createdAt: now,
                  lastStartedAt: now,
                });
              },
              onRollback: async () => {
                await store.remove(id);
              },
            });
            return meta!;
          });

          return reply
            .code(201)
            .send(
              toSession(
                created,
                true,
                activity.getActivityAt(created.id),
                status?.get(created.id),
              ),
            );
        } catch (err) {
          if (body.dirMode === 'new' || body.dirMode === 'clone') {
            await fs.rm(cwd, { recursive: true, force: true }).catch(() => {});
          }
          throw err;
        }
      },
    );

    app.patch<{ Params: { id: string }; Body: UpdateSessionRequest }>(
      '/api/sessions/:id',
      {
        schema: {
          params: SESSION_ID_PARAM_SCHEMA,
          body: UPDATE_SESSION_BODY_SCHEMA,
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        const patch: Partial<Omit<SessionMeta, 'id' | 'createdAt'>> = {};
        if (request.body.name !== undefined) {
          const trimmed = request.body.name.trim();
          if (trimmed.length < 1 || trimmed.length > 60) {
            throw new HttpError(400, 'invalid_name', 'Session name must be 1..60 characters');
          }
          patch.name = trimmed;
        }
        if (request.body.view !== undefined) {
          patch.view = request.body.view;
        }
        if (request.body.order !== undefined) {
          patch.order = request.body.order;
        }

        const result = await withLifecycleLock(async () => {
          const existing = store.get(id);
          if (!existing) return undefined;

          const updated = await store.update(id, patch);
          if (!updated) return undefined;

          const isLive = await tmux.hasSession(id);
          await broadcastSessionsLocked();
          return toSession(updated, isLive, activity.getActivityAt(id), status?.get(id));
        });

        if (!result) {
          throw new HttpError(404, 'not_found', `Session not found: ${id}`);
        }

        return reply.code(200).send(result);
      },
    );

    app.post<{ Params: { id: string } }>(
      '/api/sessions/:id/restart',
      {
        schema: {
          params: SESSION_ID_PARAM_SCHEMA,
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        const restarted = await withLifecycleLock(async () => {
          const meta = store.get(id);
          if (!meta) {
            throw new HttpError(404, 'not_found', `Session not found: ${id}`);
          }

          if (await tmux.hasSession(id)) {
            throw new HttpError(409, 'already_running', `Session ${id} is already running`);
          }

          let resolvedCwd: string;
          try {
            resolvedCwd = await resolveExisting(config.workspaceRoot, meta.cwd);
          } catch (err) {
            if (err instanceof PathError) {
              throw mapPathError(err);
            }
            throw err;
          }

          const cwdStat = await fs.stat(resolvedCwd);
          if (!cwdStat.isDirectory()) {
            throw new HttpError(
              422,
              'not_a_directory',
              `Session directory is not a directory: ${meta.cwd}`,
            );
          }

          const updated = await launchSession({
            id,
            cwd: resolvedCwd,
            model: meta.model,
            mode: meta.mode,
            conversationId: meta.conversationId,
            onLaunched: () =>
              store.update(id, {
                lastStartedAt: new Date().toISOString(),
                view: 'open',
              }),
            onRollback: async () => {
              await store.update(id, {
                lastStartedAt: meta.lastStartedAt,
                view: meta.view,
              });
            },
          });

          return updated ?? meta;
        });

        return reply
          .code(200)
          .send(
            toSession(restarted, true, activity.getActivityAt(id), status?.get(id)),
          );
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/api/sessions/:id',
      {
        schema: {
          params: SESSION_ID_PARAM_SCHEMA,
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        const removed = await withLifecycleLock(async () => {
          const existing = store.get(id);
          if (!existing) {
            return false;
          }

          abortDetector(id);
          await tmux.killSession(id);
          await store.remove(id);
          await status?.clearSession(id);
          activity.clearSession(id);
          await broadcastSessionsLocked();
          return true;
        });

        if (!removed) {
          throw new HttpError(404, 'not_found', `Session not found: ${id}`);
        }

        return reply.code(204).send();
      },
    );

    app.get('/api/agy/models', async (_request, reply) => {
      try {
        const models = await agy.listModels();
        return reply.code(200).send({ models });
      } catch (err) {
        return reply.code(200).send({
          models: [],
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });

    app.get('/api/agy/conversations', async (_request, reply) => {
      try {
        const conversations = await agy.listConversations();
        return reply.code(200).send({ conversations });
      } catch (err) {
        return reply.code(200).send({
          conversations: [],
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
  }

  return {
    reconcile,
    abortAllDetectors,
    registerRoutes,
  };
}
