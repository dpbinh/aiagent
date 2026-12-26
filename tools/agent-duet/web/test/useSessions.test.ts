import type { Session } from '@agy-web/shared';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type SessionsState,
  getEffectiveWorkState,
  isSessionUnread,
  sessionsReducer,
  useSessions,
} from '../src/useSessions';
import { makeSession } from './helpers';

describe('sessionsReducer & isSessionUnread', () => {
  const emptyState: SessionsState = {
    sessions: [],
    activity: {},
    workStates: {},
    lastSeen: {},
    activeId: null,
  };

  it('tracks sessions, activity timestamps, and unread derivation', () => {
    const s1 = makeSession({ id: 's1', name: 'One', order: 1 });
    const s2 = makeSession({ id: 's2', name: 'Two', order: 2 });

    let state = sessionsReducer(emptyState, {
      type: 'set_sessions',
      sessions: [s1, s2],
      isVisible: true,
      now: 1000,
    });
    expect(state.activeId).toBe('s1');

    // Activity on inactive session s2 -> unread
    state = sessionsReducer(state, {
      type: 'activity',
      sessionId: 's2',
      at: 2000,
      isVisible: true,
      now: 2000,
    });
    expect(isSessionUnread('s2', state.activity, state.lastSeen, state.activeId)).toBe(true);
    expect(isSessionUnread('s1', state.activity, state.lastSeen, state.activeId)).toBe(false);

    // Activity on active session s1 when visible -> updates lastSeen, never unread
    state = sessionsReducer(state, {
      type: 'activity',
      sessionId: 's1',
      at: 3000,
      isVisible: true,
      now: 3000,
    });
    expect(state.lastSeen['s1']).toBe(3000);
    expect(isSessionUnread('s1', state.activity, state.lastSeen, state.activeId)).toBe(false);

    // Selecting s2 marks it seen
    state = sessionsReducer(state, { type: 'select', id: 's2', now: 4000 });
    expect(state.activeId).toBe('s2');
    expect(state.lastSeen['s2']).toBe(4000);
    expect(isSessionUnread('s2', state.activity, state.lastSeen, state.activeId)).toBe(false);
  });

  it('prunes stale session IDs from activity and lastSeen on set_sessions', () => {
    const s1 = makeSession({ id: 's1', name: 'One', order: 1 });
    const initialState: SessionsState = {
      sessions: [s1],
      activity: { s1: 1000, stale1: 5000 },
      workStates: { stale1: { state: 'working', at: 5000 } },
      lastSeen: { s1: 1000, stale1: 4000, stale2: 9000 },
      activeId: 'stale1',
    };

    const next = sessionsReducer(initialState, {
      type: 'set_sessions',
      sessions: [s1],
      isVisible: true,
      now: 6000,
    });

    expect(next.activeId).toBe('s1');
    expect(next.activity).toEqual({ s1: 1000 });
    expect(next.workStates).toEqual({});
    expect(next.lastSeen).toEqual({ s1: 1000 });
  });

  it('clears done and error on select and stays cleared after set_sessions snapshot', () => {
    const s1 = makeSession({ id: 's1', name: 'One', order: 1 });
    const s2 = makeSession({ id: 's2', name: 'Two', order: 2 });

    let state = sessionsReducer(emptyState, {
      type: 'set_sessions',
      sessions: [s1, s2],
      isVisible: true,
      now: 1000,
    });

    // Background session s2 finishes -> done
    state = sessionsReducer(state, {
      type: 'status',
      sessionId: 's2',
      workState: 'done',
      at: 2000,
      isVisible: true,
      now: 2000,
    });
    expect(getEffectiveWorkState('s2', state.workStates, state.lastSeen)).toBe('done');

    // Selecting s2 clears done -> idle
    state = sessionsReducer(state, { type: 'select', id: 's2', now: 2500 });
    expect(getEffectiveWorkState('s2', state.workStates, state.lastSeen)).toBe('idle');

    // Subsequent snapshot with same workStateAt keeps it cleared
    state = sessionsReducer(state, {
      type: 'set_sessions',
      sessions: [
        s1,
        makeSession({ id: 's2', name: 'Two', order: 2, workState: 'done', workStateAt: 2000 }),
      ],
      isVisible: true,
      now: 3000,
    });
    expect(getEffectiveWorkState('s2', state.workStates, state.lastSeen)).toBe('idle');

    // Background session s1 ends with error -> error
    state = sessionsReducer(state, {
      type: 'status',
      sessionId: 's1',
      workState: 'error',
      at: 4000,
      isVisible: true,
      now: 4000,
    });
    expect(getEffectiveWorkState('s1', state.workStates, state.lastSeen)).toBe('error');

    // Selecting s1 clears error -> idle
    state = sessionsReducer(state, { type: 'select', id: 's1', now: 4500 });
    expect(getEffectiveWorkState('s1', state.workStates, state.lastSeen)).toBe('idle');
  });

  it('keeps waiting persistent even on active tab until a newer status arrives', () => {
    const s1 = makeSession({ id: 's1', name: 'One', order: 1 });

    let state = sessionsReducer(emptyState, {
      type: 'set_sessions',
      sessions: [s1],
      isVisible: true,
      now: 1000,
    });

    state = sessionsReducer(state, {
      type: 'status',
      sessionId: 's1',
      workState: 'waiting',
      at: 2000,
      isVisible: true,
      now: 2000,
    });
    expect(getEffectiveWorkState('s1', state.workStates, state.lastSeen)).toBe('waiting');

    state = sessionsReducer(state, { type: 'select', id: 's1', now: 3000 });
    expect(getEffectiveWorkState('s1', state.workStates, state.lastSeen)).toBe('waiting');

    state = sessionsReducer(state, { type: 'mark_active_seen', now: 4000 });
    expect(getEffectiveWorkState('s1', state.workStates, state.lastSeen)).toBe('waiting');

    // Stale event is ignored
    state = sessionsReducer(state, {
      type: 'status',
      sessionId: 's1',
      workState: 'working',
      at: 1500,
      isVisible: true,
      now: 4500,
    });
    expect(getEffectiveWorkState('s1', state.workStates, state.lastSeen)).toBe('waiting');

    // Newer status clears waiting
    state = sessionsReducer(state, {
      type: 'status',
      sessionId: 's1',
      workState: 'working',
      at: 5000,
      isVisible: true,
      now: 5000,
    });
    expect(getEffectiveWorkState('s1', state.workStates, state.lastSeen)).toBe('working');
  });

  it('returns undefined from getEffectiveWorkState when session has no hook state', () => {
    expect(getEffectiveWorkState('s1', {}, {})).toBeUndefined();
  });

  it('clears stale workStates when a session stops or restarts with a newer lastStartedAt', () => {
    const s1 = makeSession({
      id: 's1',
      name: 'One',
      order: 1,
      status: 'open',
      lastStartedAt: new Date(1000).toISOString(),
    });
    const s2 = makeSession({
      id: 's2',
      name: 'Two',
      order: 2,
      status: 'open',
      lastStartedAt: new Date(1000).toISOString(),
    });

    const initial: SessionsState = {
      sessions: [s1, s2],
      activity: {},
      workStates: {
        s1: { state: 'waiting', at: 2000 },
        s2: { state: 'working', at: 2000 },
      },
      lastSeen: {},
      activeId: 's1',
    };

    // set_sessions: s1 stopped, s2 restarted with newer lastStartedAt and no workState
    const afterSet = sessionsReducer(initial, {
      type: 'set_sessions',
      sessions: [
        makeSession({
          id: 's1',
          name: 'One',
          order: 1,
          status: 'stopped',
          lastStartedAt: new Date(1000).toISOString(),
        }),
        makeSession({
          id: 's2',
          name: 'Two',
          order: 2,
          status: 'open',
          lastStartedAt: new Date(3000).toISOString(),
        }),
      ],
      isVisible: true,
      now: 4000,
    });
    expect(afterSet.workStates['s1']).toBeUndefined();
    expect(afterSet.workStates['s2']).toBeUndefined();

    // set_sessions: keeps prev workState when running with lastStartedAt <= prevWork.at
    const kept = sessionsReducer(initial, {
      type: 'set_sessions',
      sessions: [
        makeSession({
          id: 's1',
          name: 'One',
          order: 1,
          status: 'open',
          lastStartedAt: new Date(2000).toISOString(),
        }),
      ],
      isVisible: true,
      now: 4000,
    });
    expect(kept.workStates['s1']).toEqual({ state: 'waiting', at: 2000 });

    // upsert_session: stops s1 -> clears workStates['s1']
    const afterUpsertStop = sessionsReducer(initial, {
      type: 'upsert_session',
      session: makeSession({
        id: 's1',
        name: 'One',
        order: 1,
        status: 'stopped',
        lastStartedAt: new Date(1000).toISOString(),
      }),
      now: 4000,
    });
    expect(afterUpsertStop.workStates['s1']).toBeUndefined();
    expect(afterUpsertStop.workStates['s2']).toEqual({ state: 'working', at: 2000 });

    // upsert_session: restarts s2 with newer lastStartedAt and workState: undefined -> clears workStates['s2']
    const afterUpsertRestart = sessionsReducer(initial, {
      type: 'upsert_session',
      session: makeSession({
        id: 's2',
        name: 'Two',
        order: 2,
        status: 'open',
        lastStartedAt: new Date(3000).toISOString(),
      }),
      now: 4000,
    });
    expect(afterUpsertRestart.workStates['s2']).toBeUndefined();
    expect(afterUpsertRestart.workStates['s1']).toEqual({ state: 'waiting', at: 2000 });
  });
});

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  readonly url: string;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  close = vi.fn();

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
}

describe('useSessions hook with mock WebSocket', () => {
  const originalWs = globalThis.WebSocket;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    MockWebSocket.instances = [];
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.WebSocket = originalWs;
    globalThis.fetch = originalFetch;
  });

  it('receives initial sessions and maxSessions from /ws/events without double mount fetch and prunes localStorage', async () => {
    const s1 = makeSession({ id: 's1', name: 'One', order: 1 });
    const s2 = makeSession({ id: 's2', name: 'Two', order: 2 });

    window.localStorage.setItem(
      'agy-web:lastSeen',
      JSON.stringify({ s1: 1000, gone: 2000 }),
    );
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;

    const { result } = renderHook(() => useSessions({ enabled: true }));

    const ws = MockWebSocket.instances[0];
    expect(ws).toBeDefined();
    expect(ws?.url).toContain('/ws/events');

    act(() => {
      ws?.onopen?.(new Event('open'));
      ws?.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({
            type: 'sessions',
            sessions: [s1, s2],
            maxSessions: 12,
          }),
        }),
      );
    });

    await waitFor(() => {
      expect(result.current.sessions).toHaveLength(2);
    });
    expect(result.current.maxSessions).toBe(12);
    expect(result.current.activeId).toBe('s1');
    expect(fetchSpy).not.toHaveBeenCalled();

    const storedLastSeen = JSON.parse(
      window.localStorage.getItem('agy-web:lastSeen') ?? '{}',
    ) as Record<string, number>;
    expect(storedLastSeen).toEqual({ s1: 1000 });

    act(() => {
      ws?.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({ type: 'activity', sessionId: 's2', at: Date.now() + 5000 }),
        }),
      );
    });
    expect(result.current.unread('s2')).toBe(true);
    expect(result.current.unread('s1')).toBe(false);
  });

  it('falls back to GET /api/sessions if /ws/events does not deliver initial sessions', async () => {
    vi.useFakeTimers();
    const s1 = makeSession({ id: 's1', name: 'One', order: 1 });

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([s1]), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Max-Sessions': '15',
        },
      }),
    );
    globalThis.fetch = fetchSpy;

    const { result } = renderHook(() => useSessions({ enabled: true }));
    expect(fetchSpy).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.current.sessions).toHaveLength(1);
    expect(result.current.maxSessions).toBe(15);
  });

  it('updates workState(id) on status WS frames and returns undefined when absent', async () => {
    const s1 = makeSession({ id: 's1', name: 'One', order: 1 });
    const s2 = makeSession({ id: 's2', name: 'Two', order: 2 });

    const { result } = renderHook(() => useSessions({ enabled: true }));
    const ws = MockWebSocket.instances[0];

    act(() => {
      ws?.onopen?.(new Event('open'));
      ws?.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({
            type: 'sessions',
            sessions: [s1, s2],
          }),
        }),
      );
    });

    await waitFor(() => {
      expect(result.current.sessions).toHaveLength(2);
    });
    expect(result.current.workState('s1')).toBeUndefined();
    expect(result.current.workState('s2')).toBeUndefined();

    const ts = Date.now() + 1000;
    act(() => {
      ws?.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({
            type: 'status',
            sessionId: 's2',
            workState: 'waiting',
            at: ts,
          }),
        }),
      );
    });
    expect(result.current.workState('s2')).toBe('waiting');
    expect(result.current.workState('s1')).toBeUndefined();

    act(() => {
      ws?.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({
            type: 'status',
            sessionId: 's2',
            workState: 'done',
            at: ts + 1000,
          }),
        }),
      );
    });
    expect(result.current.workState('s2')).toBe('done');

    act(() => {
      result.current.select('s2');
    });
    expect(result.current.workState('s2')).toBe('idle');
  });
});
