import type {
  CreateSessionRequest,
  EventMsg,
  Session,
  SessionView,
  WorkState,
} from '@agy-web/shared';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api } from './api';
import { nextBackoffMs } from './backoff';

const ACTIVE_ID_STORAGE_KEY = 'agy-web:activeId';
const LAST_SEEN_STORAGE_KEY = 'agy-web:lastSeen';
const DEFAULT_MAX_SESSIONS = 10;
const INITIAL_REFRESH_FALLBACK_MS = 1500;

export interface SessionsState {
  sessions: Session[];
  activity: Record<string, number>;
  workStates: Record<string, { state: WorkState; at: number }>;
  lastSeen: Record<string, number>;
  activeId: string | null;
}

export type SessionsAction =
  | { type: 'set_sessions'; sessions: Session[]; isVisible: boolean; now: number }
  | { type: 'activity'; sessionId: string; at: number; isVisible: boolean; now: number }
  | {
      type: 'status';
      sessionId: string;
      workState: WorkState;
      at: number;
      isVisible: boolean;
      now: number;
    }
  | { type: 'upsert_session'; session: Session; select?: boolean; now: number }
  | { type: 'remove_session'; id: string; now: number }
  | { type: 'select'; id: string; now: number }
  | { type: 'mark_active_seen'; now: number };

function pickNextActiveId(sessions: Session[], currentId: string | null): string | null {
  const openSessions = sessions
    .filter((s) => s.view === 'open')
    .sort((a, b) => a.order - b.order);
  if (currentId && openSessions.some((s) => s.id === currentId)) {
    return currentId;
  }
  return openSessions[0]?.id ?? null;
}

export function isSessionUnread(
  sessionId: string,
  activity: Record<string, number>,
  lastSeen: Record<string, number>,
  activeId: string | null,
): boolean {
  if (sessionId === activeId) return false;
  return (activity[sessionId] ?? 0) > (lastSeen[sessionId] ?? 0);
}

export function getEffectiveWorkState(
  sessionId: string,
  workStates: Record<string, { state: WorkState; at: number }>,
  lastSeen: Record<string, number>,
): WorkState | undefined {
  const entry = workStates[sessionId];
  if (!entry) return undefined;
  if (entry.state === 'waiting') return 'waiting';
  if (entry.state === 'done' || entry.state === 'error') {
    return (lastSeen[sessionId] ?? 0) >= entry.at ? 'idle' : entry.state;
  }
  return entry.state;
}

function markSeen(
  lastSeen: Record<string, number>,
  id: string,
  activity: Record<string, number>,
  workStates: Record<string, { state: WorkState; at: number }>,
  now: number,
): Record<string, number> {
  const seenAt = Math.max(
    lastSeen[id] ?? 0,
    activity[id] ?? 0,
    workStates[id]?.at ?? 0,
    now,
  );
  if (seenAt === lastSeen[id]) return lastSeen;
  return { ...lastSeen, [id]: seenAt };
}

function mergeWorkState(
  prev: { state: WorkState; at: number } | undefined,
  state: WorkState,
  at: number,
): { state: WorkState; at: number } {
  return prev && prev.at > at ? prev : { state, at };
}

export function sessionsReducer(state: SessionsState, action: SessionsAction): SessionsState {
  switch (action.type) {
    case 'set_sessions': {
      const validIds = new Set(action.sessions.map((s) => s.id));
      const nextActivity: Record<string, number> = {};
      const nextWorkStates: Record<string, { state: WorkState; at: number }> = {};
      for (const s of action.sessions) {
        const prev = state.activity[s.id];
        if (s.activityAt !== undefined) {
          nextActivity[s.id] = Math.max(prev ?? 0, s.activityAt);
        } else if (prev !== undefined) {
          nextActivity[s.id] = prev;
        }
        const prevWork = state.workStates[s.id];
        if (s.status === 'stopped') {
          continue;
        }
        if (s.workState !== undefined) {
          nextWorkStates[s.id] = mergeWorkState(prevWork, s.workState, s.workStateAt ?? 0);
        } else if (prevWork !== undefined && !(Date.parse(s.lastStartedAt) > prevWork.at)) {
          nextWorkStates[s.id] = prevWork;
        }
      }
      const nextActiveId = pickNextActiveId(action.sessions, state.activeId);
      const prunedLastSeen: Record<string, number> = {};
      let lastSeenChanged = false;
      for (const [id, ts] of Object.entries(state.lastSeen)) {
        if (validIds.has(id)) {
          prunedLastSeen[id] = ts;
        } else {
          lastSeenChanged = true;
        }
      }
      if (nextActiveId && action.isVisible) {
        const latest = Math.max(
          nextActivity[nextActiveId] ?? 0,
          nextWorkStates[nextActiveId]?.at ?? 0,
          prunedLastSeen[nextActiveId] ?? 0,
        );
        if (latest > (prunedLastSeen[nextActiveId] ?? 0)) {
          prunedLastSeen[nextActiveId] = Math.max(latest, action.now);
          lastSeenChanged = true;
        }
      }
      return {
        sessions: action.sessions,
        activity: nextActivity,
        workStates: nextWorkStates,
        lastSeen: lastSeenChanged ? prunedLastSeen : state.lastSeen,
        activeId: nextActiveId,
      };
    }

    case 'activity': {
      const prevAt = state.activity[action.sessionId] ?? 0;
      const nextAt = Math.max(prevAt, action.at);
      const nextActivity =
        nextAt === prevAt ? state.activity : { ...state.activity, [action.sessionId]: nextAt };
      let nextLastSeen = state.lastSeen;
      if (action.sessionId === state.activeId && action.isVisible) {
        const seenAt = Math.max(state.lastSeen[action.sessionId] ?? 0, nextAt, action.now);
        nextLastSeen = { ...state.lastSeen, [action.sessionId]: seenAt };
      }
      return {
        ...state,
        activity: nextActivity,
        lastSeen: nextLastSeen,
      };
    }

    case 'status': {
      const prev = state.workStates[action.sessionId];
      const merged = mergeWorkState(prev, action.workState, action.at);
      const nextWorkStates =
        merged === prev
          ? state.workStates
          : {
              ...state.workStates,
              [action.sessionId]: merged,
            };
      let nextLastSeen = state.lastSeen;
      if (
        action.sessionId === state.activeId &&
        action.isVisible &&
        (action.workState === 'done' || action.workState === 'error')
      ) {
        const seenAt = Math.max(state.lastSeen[action.sessionId] ?? 0, action.at, action.now);
        nextLastSeen = { ...state.lastSeen, [action.sessionId]: seenAt };
      }
      return {
        ...state,
        workStates: nextWorkStates,
        lastSeen: nextLastSeen,
      };
    }

    case 'upsert_session': {
      const exists = state.sessions.some((s) => s.id === action.session.id);
      const sessions = exists
        ? state.sessions.map((s) => (s.id === action.session.id ? action.session : s))
        : [...state.sessions, action.session];
      const preferred = action.select ? action.session.id : state.activeId;
      const nextActiveId = pickNextActiveId(sessions, preferred);
      const nextActivity =
        action.session.activityAt !== undefined
          ? {
              ...state.activity,
              [action.session.id]: Math.max(
                state.activity[action.session.id] ?? 0,
                action.session.activityAt,
              ),
            }
          : state.activity;
      let nextWorkStates = state.workStates;
      const prevWork = state.workStates[action.session.id];
      if (action.session.status === 'stopped') {
        if (prevWork !== undefined) {
          nextWorkStates = { ...state.workStates };
          delete nextWorkStates[action.session.id];
        }
      } else if (action.session.workState !== undefined) {
        const merged = mergeWorkState(
          prevWork,
          action.session.workState,
          action.session.workStateAt ?? 0,
        );
        if (merged !== prevWork) {
          nextWorkStates = {
            ...state.workStates,
            [action.session.id]: merged,
          };
        }
      } else if (prevWork !== undefined && Date.parse(action.session.lastStartedAt) > prevWork.at) {
        nextWorkStates = { ...state.workStates };
        delete nextWorkStates[action.session.id];
      }
      const nextLastSeen = nextActiveId
        ? markSeen(state.lastSeen, nextActiveId, nextActivity, nextWorkStates, action.now)
        : state.lastSeen;
      return {
        sessions,
        activity: nextActivity,
        workStates: nextWorkStates,
        lastSeen: nextLastSeen,
        activeId: nextActiveId,
      };
    }

    case 'remove_session': {
      const sessions = state.sessions.filter((s) => s.id !== action.id);
      const nextActiveId = pickNextActiveId(
        sessions,
        state.activeId === action.id ? null : state.activeId,
      );
      const nextLastSeen = { ...state.lastSeen };
      delete nextLastSeen[action.id];
      const nextActivity = { ...state.activity };
      delete nextActivity[action.id];
      const nextWorkStates = { ...state.workStates };
      delete nextWorkStates[action.id];
      return {
        sessions,
        activity: nextActivity,
        workStates: nextWorkStates,
        lastSeen: nextActiveId
          ? markSeen(nextLastSeen, nextActiveId, nextActivity, nextWorkStates, action.now)
          : nextLastSeen,
        activeId: nextActiveId,
      };
    }

    case 'select': {
      const targetExists = state.sessions.some((s) => s.id === action.id);
      if (!targetExists) return state;
      return {
        ...state,
        activeId: action.id,
        lastSeen: markSeen(state.lastSeen, action.id, state.activity, state.workStates, action.now),
      };
    }

    case 'mark_active_seen': {
      if (!state.activeId) return state;
      const nextLastSeen = markSeen(
        state.lastSeen,
        state.activeId,
        state.activity,
        state.workStates,
        action.now,
      );
      if (nextLastSeen === state.lastSeen) return state;
      return {
        ...state,
        lastSeen: nextLastSeen,
      };
    }
  }
}

function readStoredActiveId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_ID_STORAGE_KEY);
  } catch {
    return null;
  }
}

function readStoredLastSeen(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(LAST_SEEN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function isPageVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

export interface UseSessionsOptions {
  enabled?: boolean;
}

export interface UseSessionsResult {
  sessions: Session[];
  activity: Record<string, number>;
  lastSeen: Record<string, number>;
  activeId: string | null;
  maxSessions: number;
  unread: (id: string) => boolean;
  workState: (id: string) => WorkState | undefined;
  select: (id: string) => void;
  create: (req: CreateSessionRequest) => Promise<Session>;
  rename: (id: string, name: string) => Promise<Session>;
  setView: (id: string, view: SessionView) => Promise<Session>;
  kill: (id: string) => Promise<void>;
  restart: (id: string) => Promise<Session>;
  refresh: () => Promise<void>;
}

export function useSessions(options: UseSessionsOptions = {}): UseSessionsResult {
  const { enabled = true } = options;
  const [maxSessions, setMaxSessions] = useState(DEFAULT_MAX_SESSIONS);

  const [state, dispatch] = useReducer(sessionsReducer, undefined, () => ({
    sessions: [],
    activity: {},
    workStates: {},
    lastSeen: readStoredLastSeen(),
    activeId: readStoredActiveId(),
  }));

  useEffect(() => {
    try {
      if (state.activeId) {
        window.localStorage.setItem(ACTIVE_ID_STORAGE_KEY, state.activeId);
      } else {
        window.localStorage.removeItem(ACTIVE_ID_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [state.activeId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_SEEN_STORAGE_KEY, JSON.stringify(state.lastSeen));
    } catch {
      // ignore storage quota errors
    }
  }, [state.lastSeen]);

  const refresh = useCallback(async () => {
    const res = await api.listSessions();
    if (res.maxSessions !== undefined) {
      setMaxSessions(res.maxSessions);
    }
    dispatch({
      type: 'set_sessions',
      sessions: res.sessions,
      isVisible: isPageVisible(),
      now: Date.now(),
    });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const onVisibility = () => {
      if (isPageVisible()) {
        dispatch({ type: 'mark_active_seen', now: Date.now() });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [enabled]);

  const reconnectTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let disposed = false;
    let attempt = 0;
    let receivedInitialSessions = false;
    let socket: WebSocket | undefined;

    let fallbackTimer: number | undefined = window.setTimeout(() => {
      fallbackTimer = undefined;
      if (!disposed && !receivedInitialSessions) {
        void refresh().catch(() => {
          // 401 handled by api client
        });
      }
    }, INITIAL_REFRESH_FALLBACK_MS);

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/events`;
      const ws = new WebSocket(url);
      socket = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        attempt = 0;
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        let msg: EventMsg;
        try {
          msg = JSON.parse(event.data) as EventMsg;
        } catch {
          return;
        }
        if (msg.type === 'sessions') {
          receivedInitialSessions = true;
          if (fallbackTimer !== undefined) {
            window.clearTimeout(fallbackTimer);
            fallbackTimer = undefined;
          }
          if (msg.maxSessions !== undefined) {
            setMaxSessions(msg.maxSessions);
          }
          dispatch({
            type: 'set_sessions',
            sessions: msg.sessions,
            isVisible: isPageVisible(),
            now: Date.now(),
          });
        } else if (msg.type === 'activity') {
          dispatch({
            type: 'activity',
            sessionId: msg.sessionId,
            at: msg.at,
            isVisible: isPageVisible(),
            now: Date.now(),
          });
        } else if (msg.type === 'status') {
          dispatch({
            type: 'status',
            sessionId: msg.sessionId,
            workState: msg.workState,
            at: msg.at,
            isVisible: isPageVisible(),
            now: Date.now(),
          });
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        const delay = nextBackoffMs(attempt);
        attempt += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
      if (reconnectTimerRef.current !== undefined) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = undefined;
      }
      socket?.close();
    };
  }, [enabled, refresh]);

  const select = useCallback((id: string) => {
    dispatch({ type: 'select', id, now: Date.now() });
  }, []);

  const create = useCallback(async (req: CreateSessionRequest) => {
    const created = await api.createSession(req);
    dispatch({ type: 'upsert_session', session: created, select: true, now: Date.now() });
    return created;
  }, []);

  const rename = useCallback(async (id: string, name: string) => {
    const updated = await api.updateSession(id, { name });
    dispatch({ type: 'upsert_session', session: updated, now: Date.now() });
    return updated;
  }, []);

  const setView = useCallback(async (id: string, view: SessionView) => {
    const updated = await api.updateSession(id, { view });
    dispatch({
      type: 'upsert_session',
      session: updated,
      select: view === 'open',
      now: Date.now(),
    });
    return updated;
  }, []);

  const kill = useCallback(async (id: string) => {
    await api.deleteSession(id);
    dispatch({ type: 'remove_session', id, now: Date.now() });
  }, []);

  const restart = useCallback(async (id: string) => {
    const updated = await api.restartSession(id);
    dispatch({ type: 'upsert_session', session: updated, select: true, now: Date.now() });
    return updated;
  }, []);

  const unread = useCallback(
    (id: string) => isSessionUnread(id, state.activity, state.lastSeen, state.activeId),
    [state.activity, state.lastSeen, state.activeId],
  );

  const workState = useCallback(
    (id: string) => getEffectiveWorkState(id, state.workStates, state.lastSeen),
    [state.workStates, state.lastSeen],
  );

  return {
    sessions: state.sessions,
    activity: state.activity,
    lastSeen: state.lastSeen,
    activeId: state.activeId,
    maxSessions,
    unread,
    workState,
    select,
    create,
    rename,
    setView,
    kill,
    restart,
    refresh,
  };
}
