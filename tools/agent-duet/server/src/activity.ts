import type { EventMsg, Session } from '@agy-web/shared';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { assertWsAllowed } from './auth.js';
import type { WorkStatusService } from './status.js';
import type { TmuxClient } from './tmux.js';

const POLL_INTERVAL_MS = 1000;
const WS_PING_INTERVAL_MS = 30_000;
const TOUCH_THROTTLE_MS = 1000;

export interface ActivityService {
  getActivityAt(sessionId: string): number | undefined;
  clearSession(sessionId: string): void;
  touch(sessionId: string): void;
  broadcast(msg: EventMsg): void;
  pollNow(): Promise<void>;
  start(): void;
  stop(): void;
  registerRoutes(app: FastifyInstance): void;
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

export function createActivityService(deps: {
  tmux: TmuxClient;
  reconcile: () => Promise<Session[]>;
  maxSessions?: number;
  status?: WorkStatusService;
  getStartedAtMap?: () => Map<string, number>;
}): ActivityService {
  const { tmux, reconcile, maxSessions, status, getStartedAtMap } = deps;
  const activityCache = new Map<string, number>();
  const lastEmittedAt = new Map<string, number>();
  const clients = new Set<WebSocket>();
  const aliveSockets = new WeakMap<WebSocket, boolean>();

  let lastLiveIds: Set<string> | undefined;
  let pollTimer: NodeJS.Timeout | undefined;
  let pingTimer: NodeJS.Timeout | undefined;
  let inFlightPoll: Promise<void> | undefined;
  let started = false;
  let stopped = false;

  function broadcast(msg: EventMsg): void {
    if (msg.type === 'sessions') {
      lastLiveIds = new Set(
        msg.sessions.filter((s) => s.status !== 'stopped').map((s) => s.id),
      );
    }
    if (clients.size === 0) return;
    const payload = JSON.stringify(msg);
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  function emitActivity(sessionId: string, at: number): void {
    const prevEmitted = lastEmittedAt.get(sessionId) ?? 0;
    if (at - prevEmitted < TOUCH_THROTTLE_MS) {
      return;
    }
    lastEmittedAt.set(sessionId, at);
    broadcast({ type: 'activity', sessionId, at });
  }

  function getActivityAt(sessionId: string): number | undefined {
    return activityCache.get(sessionId);
  }

  function clearSession(sessionId: string): void {
    activityCache.delete(sessionId);
    lastEmittedAt.delete(sessionId);
    lastLiveIds?.delete(sessionId);
    void status?.clearSession(sessionId);
  }

  function touch(sessionId: string): void {
    const now = Date.now();
    const prev = activityCache.get(sessionId) ?? 0;
    if (now > prev) {
      activityCache.set(sessionId, now);
    }
    emitActivity(sessionId, now);
  }

  async function pollOnce(): Promise<void> {
    if (inFlightPoll) {
      return inFlightPoll;
    }

    const run = (async () => {
      const activityMap = await tmux.activity();
      const currentLiveIds = new Set(activityMap.keys());

      for (const [id, ts] of activityMap.entries()) {
        const prev = activityCache.get(id);
        if (prev === undefined) {
          activityCache.set(id, ts);
        } else if (ts > prev) {
          activityCache.set(id, ts);
          emitActivity(id, ts);
        }
      }

      // Prune activity entries for sessions no longer running
      for (const id of activityCache.keys()) {
        if (!currentLiveIds.has(id)) {
          activityCache.delete(id);
          lastEmittedAt.delete(id);
        }
      }

      await status?.reconcile(currentLiveIds, activityCache, getStartedAtMap?.());

      if (lastLiveIds !== undefined && !setsEqual(currentLiveIds, lastLiveIds)) {
        lastLiveIds = currentLiveIds;
        const sessions = await reconcile();
        broadcast({ type: 'sessions', sessions });
      } else {
        lastLiveIds = currentLiveIds;
      }
    })().finally(() => {
      inFlightPoll = undefined;
    });

    inFlightPoll = run;
    return run;
  }

  function start(): void {
    if (started) return;
    started = true;
    stopped = false;

    const runTick = async () => {
      try {
        await pollOnce();
      } catch (err) {
        console.warn(
          '[activity] poll error:',
          err instanceof Error ? err.message : err,
        );
      } finally {
        if (!stopped) {
          pollTimer = setTimeout(() => void runTick(), POLL_INTERVAL_MS);
          pollTimer.unref();
        }
      }
    };

    void runTick();

    if (pingTimer === undefined) {
      pingTimer = setInterval(() => {
        for (const ws of clients) {
          if (aliveSockets.get(ws) === false) {
            clients.delete(ws);
            ws.terminate();
            continue;
          }
          aliveSockets.set(ws, false);
          if (ws.readyState === WebSocket.OPEN) {
            ws.ping();
          }
        }
      }, WS_PING_INTERVAL_MS);
      pingTimer.unref();
    }
  }

  function stop(): void {
    started = false;
    stopped = true;
    lastLiveIds = undefined;
    if (pollTimer !== undefined) {
      clearTimeout(pollTimer);
      pollTimer = undefined;
    }
    if (pingTimer !== undefined) {
      clearInterval(pingTimer);
      pingTimer = undefined;
    }
    for (const ws of clients) {
      ws.close();
    }
    clients.clear();
  }

  function registerRoutes(app: FastifyInstance): void {
    app.get(
      '/ws/events',
      {
        websocket: true,
        preValidation: assertWsAllowed,
      },
      async (socket) => {
        clients.add(socket);
        aliveSockets.set(socket, true);

        socket.on('pong', () => {
          aliveSockets.set(socket, true);
        });
        socket.on('close', () => {
          clients.delete(socket);
        });
        socket.on('error', () => {
          clients.delete(socket);
        });

        try {
          const sessions = await reconcile();
          if (socket.readyState === WebSocket.OPEN) {
            const msg: EventMsg = {
              type: 'sessions',
              sessions,
              ...(maxSessions !== undefined ? { maxSessions } : {}),
            };
            socket.send(JSON.stringify(msg));
          }
        } catch (err) {
          console.warn(
            '[activity] failed to send initial sessions:',
            err instanceof Error ? err.message : err,
          );
        }
      },
    );
  }

  return {
    getActivityAt,
    clearSession,
    touch,
    broadcast,
    pollNow: pollOnce,
    start,
    stop,
    registerRoutes,
  };
}
