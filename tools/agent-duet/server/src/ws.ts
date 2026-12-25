import type { TermClientMsg, TermServerMsg } from '@agy-web/shared';
import type { FastifyInstance } from 'fastify';
import * as nodePty from 'node-pty';
import type { IPty } from 'node-pty';
import { type RawData, WebSocket } from 'ws';
import type { ActivityService } from './activity.js';
import { isWsAllowed } from './auth.js';
import { childEnv } from './child-env.js';
import type { AppConfig } from './config.js';
import { isValidSessionId } from './ids.js';
import type { TmuxClient } from './tmux.js';

const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 40;
const MIN_COLS = 10;
const MAX_COLS = 500;
const MIN_ROWS = 5;
const MAX_ROWS = 200;

const WS_PING_INTERVAL_MS = 30_000;
const HIGH_WATER_MARK_BYTES = 1024 * 1024;
const DRAIN_RESUME_BYTES = 512 * 1024;
const DRAIN_CHECK_INTERVAL_MS = 50;

export interface WsBridgeDeps {
  config: Pick<AppConfig, 'workspaceRoot'>;
  tmux: TmuxClient;
  activity: ActivityService;
}

export interface WsBridgeService {
  registerRoutes(app: FastifyInstance): void;
  closeAll(): void;
  activeCount(sessionId?: string): number;
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function rawDataToUtf8(data: RawData): string {
  if (Buffer.isBuffer(data)) {
    return data.toString('utf8');
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  return Buffer.from(data).toString('utf8');
}

function sendJson(socket: WebSocket, msg: TermServerMsg): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(msg));
  }
}

export function createWsBridgeService(deps: WsBridgeDeps): WsBridgeService {
  const { config, tmux, activity } = deps;
  const bridges = new Map<string, Set<IPty>>();

  function trackPty(sessionId: string, pty: IPty): void {
    let set = bridges.get(sessionId);
    if (!set) {
      set = new Set<IPty>();
      bridges.set(sessionId, set);
    }
    set.add(pty);
  }

  function untrackPty(sessionId: string, pty: IPty): void {
    const set = bridges.get(sessionId);
    if (!set) return;
    set.delete(pty);
    if (set.size === 0) {
      bridges.delete(sessionId);
    }
  }

  function activeCount(sessionId?: string): number {
    if (sessionId !== undefined) {
      return bridges.get(sessionId)?.size ?? 0;
    }
    let total = 0;
    for (const set of bridges.values()) {
      total += set.size;
    }
    return total;
  }

  function closeAll(): void {
    for (const [sessionId, set] of bridges.entries()) {
      for (const pty of set) {
        try {
          pty.kill();
        } catch {
          // ignore if already exited
        }
      }
      bridges.delete(sessionId);
    }
  }

  function registerRoutes(app: FastifyInstance): void {
    app.get<{
      Params: { id: string };
      Querystring: { cols?: string; rows?: string };
    }>(
      '/ws/sessions/:id',
      { websocket: true },
      async (socket, request) => {
        if (!isWsAllowed(request)) {
          socket.close(4401, 'unauthorized');
          return;
        }

        const { id } = request.params;
        if (!isValidSessionId(id)) {
          socket.close(4404, 'stopped');
          return;
        }

        let closedEarly = false;
        const onEarlyClose = () => {
          closedEarly = true;
        };
        socket.once('close', onEarlyClose);

        let alive = false;
        try {
          alive = await tmux.hasSession(id);
        } catch (err) {
          request.log.warn({ err, sessionId: id }, 'failed to check tmux session');
        } finally {
          socket.off('close', onEarlyClose);
        }

        if (closedEarly || socket.readyState !== WebSocket.OPEN) {
          return;
        }

        if (!alive) {
          socket.close(4404, 'stopped');
          return;
        }

        const cols = clampInt(request.query.cols, MIN_COLS, MAX_COLS, DEFAULT_COLS);
        const rows = clampInt(request.query.rows, MIN_ROWS, MAX_ROWS, DEFAULT_ROWS);
        const { file, args } = tmux.attachArgs(id);

        let pty: IPty;
        try {
          pty = nodePty.spawn(file, args, {
            name: 'xterm-256color',
            cols,
            rows,
            cwd: config.workspaceRoot,
            env: childEnv({
              TERM: 'xterm-256color',
              LANG: process.env.LANG ?? 'C.UTF-8',
            }),
          });
        } catch (err) {
          request.log.error({ err, sessionId: id }, 'failed to spawn pty for tmux attach');
          sendJson(socket, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Failed to attach terminal',
          });
          socket.close(1011, 'pty_spawn_failed');
          return;
        }

        trackPty(id, pty);

        let ptyExited = false;
        let cleaned = false;
        let paused = false;
        let isAlive = true;
        let drainTimer: NodeJS.Timeout | undefined;
        let pingTimer: NodeJS.Timeout | undefined;

        const stopDrainTimer = () => {
          if (drainTimer !== undefined) {
            clearInterval(drainTimer);
            drainTimer = undefined;
          }
        };

        const checkDrain = () => {
          if (!paused) return;
          if (ptyExited || socket.readyState !== WebSocket.OPEN) {
            stopDrainTimer();
            return;
          }
          if (socket.bufferedAmount <= DRAIN_RESUME_BYTES) {
            paused = false;
            stopDrainTimer();
            try {
              pty.resume();
            } catch {
              // ignore if already exited
            }
          }
        };

        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          stopDrainTimer();
          if (pingTimer !== undefined) {
            clearInterval(pingTimer);
            pingTimer = undefined;
          }
          untrackPty(id, pty);
          dataSub.dispose();
          exitSub.dispose();
          if (!ptyExited) {
            ptyExited = true;
            try {
              pty.kill();
            } catch {
              // ignore if already dead
            }
          }
        };

        const dataSub = pty.onData((chunk) => {
          if (socket.readyState !== WebSocket.OPEN) return;
          socket.send(Buffer.from(chunk, 'utf8'), { binary: true }, () => {
            checkDrain();
          });
          activity.touch(id);

          if (!paused && socket.bufferedAmount > HIGH_WATER_MARK_BYTES) {
            paused = true;
            try {
              pty.pause();
            } catch {
              // ignore if already exited
            }
            if (drainTimer === undefined) {
              drainTimer = setInterval(checkDrain, DRAIN_CHECK_INTERVAL_MS);
              drainTimer.unref();
            }
          }
        });

        const exitSub = pty.onExit(() => {
          ptyExited = true;
          cleanup();
          sendJson(socket, { type: 'exit' });
          if (
            socket.readyState === WebSocket.OPEN ||
            socket.readyState === WebSocket.CONNECTING
          ) {
            socket.close(1000);
          }
        });

        socket.on('message', (data, isBinary) => {
          if (isBinary) {
            if (!ptyExited) {
              pty.write(rawDataToUtf8(data));
            }
            return;
          }

          let parsed: unknown;
          try {
            parsed = JSON.parse(rawDataToUtf8(data));
          } catch {
            return;
          }
          if (!parsed || typeof parsed !== 'object') return;

          const msg = parsed as Partial<TermClientMsg>;
          if (msg.type === 'resize') {
            if (typeof msg.cols !== 'number' || typeof msg.rows !== 'number') return;
            const nextCols = clampInt(msg.cols, MIN_COLS, MAX_COLS, DEFAULT_COLS);
            const nextRows = clampInt(msg.rows, MIN_ROWS, MAX_ROWS, DEFAULT_ROWS);
            if (!ptyExited) {
              try {
                pty.resize(nextCols, nextRows);
              } catch {
                // ignore if already exited
              }
            }
          } else if (msg.type === 'ping') {
            sendJson(socket, { type: 'pong' });
          }
        });

        socket.on('pong', () => {
          isAlive = true;
        });

        pingTimer = setInterval(() => {
          if (!isAlive) {
            socket.terminate();
            return;
          }
          isAlive = false;
          if (socket.readyState === WebSocket.OPEN) {
            socket.ping();
          }
        }, WS_PING_INTERVAL_MS);
        pingTimer.unref();

        socket.on('close', cleanup);
        socket.on('error', cleanup);
      },
    );
  }

  return {
    registerRoutes,
    closeAll,
    activeCount,
  };
}
