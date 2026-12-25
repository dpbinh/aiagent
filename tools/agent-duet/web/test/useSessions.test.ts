import type { Session } from '@agy-web/shared';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type SessionsState,
  isSessionUnread,
  sessionsReducer,
  useSessions,
} from '../src/useSessions';
import { makeSession } from './helpers';

describe('sessionsReducer & isSessionUnread', () => {
  const emptyState: SessionsState = {
    sessions: [],
    activity: {},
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
    expect(next.lastSeen).toEqual({ s1: 1000 });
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
});
