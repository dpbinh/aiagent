import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { WorkState } from '@agy-web/shared';
import { isValidSessionId } from './ids.js';
import {
  detectPromptFromPane,
  type InternalWorkState,
  parseHookEventRecord,
  reduceHookEvent,
  toPublicWorkState,
} from './work-state.js';

const WATCH_DEBOUNCE_MS = 30;
const CAPTURE_THROTTLE_MS = 1000;
const DEFAULT_TOOL_PENDING_IDLE_MS = 1500;
const CAPTURE_LINES = 30;

export interface WorkStatusService {
  get(sessionId: string): { workState: WorkState; at: number } | undefined;
  clearSession(sessionId: string): Promise<void>;
  reconcile(
    liveIds: Set<string>,
    activityMap: Map<string, number>,
    startedAtMap?: Map<string, number>,
  ): Promise<void>;
  start(): void;
  stop(): void;
}

export interface WorkStatusServiceDeps {
  eventsDir: string;
  capturePane: (sessionId: string, lines?: number) => Promise<string | null>;
  onChange: (sessionId: string, workState: WorkState, at: number) => void;
  getStartedAt?: (sessionId: string) => number | undefined;
  now?: () => number;
  toolPendingIdleMs?: number;
}

export function createWorkStatusService(
  deps: WorkStatusServiceDeps,
): WorkStatusService {
  const {
    eventsDir,
    capturePane,
    onChange,
    getStartedAt,
    now = Date.now,
    toolPendingIdleMs = DEFAULT_TOOL_PENDING_IDLE_MS,
  } = deps;

  const internalStates = new Map<string, InternalWorkState>();
  const lastEmitted = new Map<string, { workState: WorkState; at: number }>();
  const lastMtimeMs = new Map<string, number>();
  const lastCaptureAt = new Map<string, number>();
  const lastStartedAt = new Map<string, number>();
  const preStartWaiting = new Set<string>();
  const debounceTimers = new Map<string, NodeJS.Timeout>();
  const sessionGen = new Map<string, number>();

  let liveSessionIds: Set<string> | undefined;
  let watcher: fsSync.FSWatcher | undefined;
  let watchWarned = false;
  let captureWarned = false;
  let stopped = false;

  function currentGen(sessionId: string): number {
    return sessionGen.get(sessionId) ?? 0;
  }

  function isStale(sessionId: string, gen: number): boolean {
    return stopped || currentGen(sessionId) !== gen;
  }

  async function safeCapturePane(
    sessionId: string,
    lines: number,
  ): Promise<string | null> {
    try {
      return await capturePane(sessionId, lines);
    } catch (err) {
      if (!captureWarned) {
        captureWarned = true;
        console.warn(
          '[status] capturePane failed; continuing without pane inspection:',
          err instanceof Error ? err.message : String(err),
        );
      }
      return null;
    }
  }

  function eventFilePath(sessionId: string): string {
    return path.join(eventsDir, `${sessionId}.json`);
  }

  function warnWatchFailure(err: unknown): void {
    if (watchWarned) return;
    watchWarned = true;
    console.warn(
      '[status] fs.watch unavailable; falling back to poll reconciliation:',
      err instanceof Error ? err.message : String(err),
    );
  }

  function emitIfChanged(
    sessionId: string,
    pub: { workState: WorkState; at: number } | undefined,
  ): void {
    if (!pub) return;
    const prev = lastEmitted.get(sessionId);
    if (!prev || prev.workState !== pub.workState || pub.at > prev.at) {
      lastEmitted.set(sessionId, pub);
      onChange(sessionId, pub.workState, pub.at);
    }
  }

  function resolveStartedAt(
    sessionId: string,
    explicit?: number,
  ): number | undefined {
    return explicit ?? lastStartedAt.get(sessionId) ?? getStartedAt?.(sessionId);
  }

  function applyRecord(
    sessionId: string,
    raw: unknown,
    startedAt?: number,
  ): void {
    const record = parseHookEventRecord(raw);
    if (!record) return;

    const sessionStartedAt = resolveStartedAt(sessionId, startedAt);
    if (sessionStartedAt !== undefined && record.at < sessionStartedAt) {
      return;
    }

    const wasPreStart = preStartWaiting.has(sessionId);
    const prev = wasPreStart ? undefined : internalStates.get(sessionId);
    const next = reduceHookEvent(prev, record);

    if (wasPreStart) {
      preStartWaiting.delete(sessionId);
    }

    internalStates.set(sessionId, next);
    emitIfChanged(sessionId, toPublicWorkState(next));
  }

  async function readAndApplyFile(
    sessionId: string,
    opts?: { force?: boolean; startedAt?: number },
  ): Promise<void> {
    if (stopped) return;
    const gen = currentGen(sessionId);
    const filePath = eventFilePath(sessionId);
    let stat: fsSync.Stats;
    try {
      stat = await fs.stat(filePath);
    } catch {
      return;
    }
    if (isStale(sessionId, gen)) return;

    const prevMtime = lastMtimeMs.get(sessionId);
    if (!opts?.force && prevMtime !== undefined && stat.mtimeMs <= prevMtime) {
      return;
    }

    let rawText: string;
    try {
      rawText = await fs.readFile(filePath, 'utf8');
    } catch {
      return;
    }
    if (isStale(sessionId, gen)) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return;
    }

    lastMtimeMs.set(sessionId, stat.mtimeMs);
    applyRecord(sessionId, parsed, opts?.startedAt);
  }

  function scheduleWatchRead(sessionId: string): void {
    if (stopped) return;
    if (liveSessionIds !== undefined && !liveSessionIds.has(sessionId)) return;
    if (getStartedAt && getStartedAt(sessionId) === undefined) return;
    const existing = debounceTimers.get(sessionId);
    if (existing !== undefined) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      debounceTimers.delete(sessionId);
      if (stopped) return;
      void readAndApplyFile(sessionId, { force: true });
    }, WATCH_DEBOUNCE_MS);
    timer.unref();
    debounceTimers.set(sessionId, timer);
  }

  function deleteInMemory(sessionId: string): void {
    sessionGen.set(sessionId, currentGen(sessionId) + 1);
    const timer = debounceTimers.get(sessionId);
    if (timer !== undefined) {
      clearTimeout(timer);
      debounceTimers.delete(sessionId);
    }
    internalStates.delete(sessionId);
    lastEmitted.delete(sessionId);
    lastMtimeMs.delete(sessionId);
    lastCaptureAt.delete(sessionId);
    lastStartedAt.delete(sessionId);
    preStartWaiting.delete(sessionId);
  }

  function get(
    sessionId: string,
  ): { workState: WorkState; at: number } | undefined {
    return toPublicWorkState(internalStates.get(sessionId));
  }

  async function clearSession(sessionId: string): Promise<void> {
    deleteInMemory(sessionId);
    await fs.rm(eventFilePath(sessionId), { force: true }).catch(() => {});
  }

  async function reconcile(
    liveIds: Set<string>,
    activityMap: Map<string, number>,
    startedAtMap?: Map<string, number>,
  ): Promise<void> {
    if (stopped) return;
    liveSessionIds = new Set(liveIds);

    if (startedAtMap) {
      for (const [id, ts] of startedAtMap.entries()) {
        if (liveIds.has(id)) {
          lastStartedAt.set(id, ts);
        }
      }
    }

    // Prune in-memory state for dead sessions in a single pass
    const trackedIds = new Set<string>([
      ...internalStates.keys(),
      ...lastEmitted.keys(),
      ...lastMtimeMs.keys(),
      ...lastCaptureAt.keys(),
      ...lastStartedAt.keys(),
      ...preStartWaiting,
      ...debounceTimers.keys(),
    ]);
    for (const id of trackedIds) {
      if (!liveIds.has(id)) {
        deleteInMemory(id);
      }
    }

    // Prune orphan hook event files for dead sessions
    try {
      const entries = await fs.readdir(eventsDir);
      await Promise.all(
        entries.map(async (entry) => {
          if (!entry.endsWith('.json')) return;
          const id = entry.slice(0, -5);
          if (!isValidSessionId(id) || liveIds.has(id)) return;
          await fs.rm(path.join(eventsDir, entry), { force: true }).catch(() => {});
        }),
      );
    } catch {
      // Ignore directory scan errors during reconcile
    }

    // Reconcile each live session
    for (const id of liveIds) {
      if (stopped) return;
      const gen = currentGen(id);
      await readAndApplyFile(id, { startedAt: startedAtMap?.get(id) });
      if (isStale(id, gen)) continue;

      const currentTime = now();
      const internal = internalStates.get(id);
      const activityAt = activityMap.get(id);
      const lastCaptured = lastCaptureAt.get(id) ?? -Infinity;
      const canCapture = currentTime - lastCaptured >= CAPTURE_THROTTLE_MS;

      if (!canCapture) continue;

      if (internal?.state === 'tool_pending') {
        const lastActive = Math.max(internal.at, activityAt ?? 0);
        if (currentTime - lastActive < toolPendingIdleMs) continue;

        lastCaptureAt.set(id, currentTime);
        const pane = await safeCapturePane(id, CAPTURE_LINES);
        if (isStale(id, gen)) continue;
        if (pane !== null && internalStates.get(id) === internal && detectPromptFromPane(pane)) {
          const next: InternalWorkState = { state: 'waiting', at: now() };
          internalStates.set(id, next);
          emitIfChanged(id, toPublicWorkState(next));
        }
        continue;
      }

      if (internal === undefined) {
        if (activityAt !== undefined && currentTime - activityAt < toolPendingIdleMs) {
          continue;
        }
        lastCaptureAt.set(id, currentTime);
        const pane = await safeCapturePane(id, CAPTURE_LINES);
        if (isStale(id, gen)) continue;
        if (pane !== null && internalStates.get(id) === undefined && detectPromptFromPane(pane)) {
          const next: InternalWorkState = { state: 'waiting', at: now() };
          internalStates.set(id, next);
          preStartWaiting.add(id);
          emitIfChanged(id, toPublicWorkState(next));
        }
        continue;
      }

      if (preStartWaiting.has(id)) {
        lastCaptureAt.set(id, currentTime);
        const pane = await safeCapturePane(id, CAPTURE_LINES);
        if (isStale(id, gen)) continue;
        if (pane !== null && preStartWaiting.has(id) && !detectPromptFromPane(pane)) {
          preStartWaiting.delete(id);
          const next: InternalWorkState = { state: 'idle', at: now() };
          internalStates.set(id, next);
          emitIfChanged(id, toPublicWorkState(next));
        }
      }
    }
  }

  function start(): void {
    if (watcher) return;
    stopped = false;
    try {
      fsSync.mkdirSync(eventsDir, { recursive: true });
      const w = fsSync.watch(eventsDir, (_eventType, filename) => {
        if (!filename) return;
        const name = String(filename);
        if (!name.endsWith('.json')) return;
        const sessionId = name.slice(0, -5);
        if (!isValidSessionId(sessionId)) return;
        scheduleWatchRead(sessionId);
      });
      w.on('error', (err) => {
        warnWatchFailure(err);
        if (watcher === w) {
          watcher = undefined;
        }
        try {
          w.close();
        } catch {
          // ignore close error
        }
      });
      watcher = w;
    } catch (err) {
      warnWatchFailure(err);
    }
  }

  function stop(): void {
    stopped = true;
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // ignore close error
      }
      watcher = undefined;
    }
    for (const timer of debounceTimers.values()) {
      clearTimeout(timer);
    }
    debounceTimers.clear();
  }

  return {
    get,
    clearSession,
    reconcile,
    start,
    stop,
  };
}
