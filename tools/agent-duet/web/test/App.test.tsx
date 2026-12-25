import type { DirListing, Session } from '@agy-web/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSession } from './helpers';

const mockTerminals: Array<{
  dispose: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
}> = [];

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    write = vi.fn();
    reset = vi.fn();
    focus = vi.fn();
    dispose = vi.fn();
    loadAddon = vi.fn();
    open = vi.fn();
    onData = () => ({ dispose: vi.fn() });
    onBinary = () => ({ dispose: vi.fn() });

    constructor() {
      mockTerminals.push(this);
    }
  },
}));

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit = vi.fn();
  },
}));

vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: class {},
}));

class MockWebSocket {
  static OPEN = 1;
  static instances: MockWebSocket[] = [];
  readonly url: string;
  readyState = MockWebSocket.OPEN;
  binaryType = 'blob';
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  send = vi.fn();
  close = vi.fn();

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
}

import { App } from '../src/App';
import { ApiRequestError, api, notifyAuthRequired } from '../src/api';

describe('App', () => {
  const originalWs = globalThis.WebSocket;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    window.localStorage.clear();
    mockTerminals.length = 0;
    MockWebSocket.instances = [];
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
    globalThis.ResizeObserver = class {
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.WebSocket = originalWs;
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
  });

  function sendEventsSessions(sessions: Session[]) {
    const eventsWs = MockWebSocket.instances.find((ws) => ws.url.endsWith('/ws/events'));
    expect(eventsWs).toBeDefined();
    act(() => {
      eventsWs!.onopen?.(new Event('open'));
      eventsWs!.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({ type: 'sessions', sessions, maxSessions: 10 }),
        }),
      );
    });
  }

  it('enforces auth gate: loading -> Login on 401 -> app after login -> Login on auth:required', async () => {
    const user = userEvent.setup();
    let rejectMe!: (err: unknown) => void;
    vi.spyOn(api, 'getMe').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectMe = reject;
        }),
    );
    vi.spyOn(api, 'login').mockResolvedValueOnce(undefined);

    render(<App />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();

    act(() => {
      rejectMe(new ApiRequestError(401, 'unauthorized', 'Authentication required'));
    });

    const passwordInput = await screen.findByLabelText('Password');
    await user.type(passwordInput, 'my-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Logout' })).toBeInTheDocument();
    });

    act(() => {
      notifyAuthRequired();
    });

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
  });

  it('keeps open terminal tabs mounted when switching active tabs', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getMe').mockResolvedValueOnce({ authenticated: true });

    const s1 = makeSession({ id: 'sess000001', name: 'Tab One', order: 1 });
    const s2 = makeSession({ id: 'sess000002', name: 'Tab Two', order: 2 });

    render(<App />);
    await screen.findByRole('button', { name: 'Logout' });

    sendEventsSessions([s1, s2]);

    await waitFor(() => {
      const sessionSockets = MockWebSocket.instances.filter((w) =>
        w.url.includes('/ws/sessions/'),
      );
      expect(sessionSockets).toHaveLength(2);
    });

    const ws1 = MockWebSocket.instances.find((w) => w.url.includes('/ws/sessions/sess000001'))!;
    const ws2 = MockWebSocket.instances.find((w) => w.url.includes('/ws/sessions/sess000002'))!;
    expect(mockTerminals).toHaveLength(2);

    // Switch active tab from Tab One to Tab Two
    await user.click(screen.getByRole('tab', { name: /Tab Two/ }));

    expect(ws1.close).not.toHaveBeenCalled();
    expect(ws2.close).not.toHaveBeenCalled();
    expect(mockTerminals[0]!.dispose).not.toHaveBeenCalled();
    expect(mockTerminals[1]!.dispose).not.toHaveBeenCalled();

    const mainEl = screen.getByRole('main');
    const tabContainers = Array.from(mainEl.children);
    expect(tabContainers).toHaveLength(2);
    expect(tabContainers[0]).toHaveClass('hidden');
    expect(tabContainers[1]).not.toHaveClass('hidden');
  });

  it('toggles FileBrowser panel on Ctrl+Shift+E when active session is running', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValueOnce({ authenticated: true });
    const listing: DirListing = { path: '', atRoot: false, entries: [] };
    vi.spyOn(api, 'listFiles').mockResolvedValue(listing);

    const running = makeSession({ id: 'sess000001', name: 'Active', status: 'open', order: 1 });
    const stopped = makeSession({
      id: 'sess000002',
      name: 'Stopped',
      status: 'stopped',
      view: 'open',
      order: 2,
    });

    render(<App />);
    await screen.findByRole('button', { name: 'Logout' });

    sendEventsSessions([running, stopped]);
    await screen.findByRole('tab', { name: /Active/ });

    expect(screen.queryByLabelText('Files panel')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'E', ctrlKey: true, shiftKey: true });
    expect(await screen.findByLabelText('Files panel')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'e', ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(screen.queryByLabelText('Files panel')).not.toBeInTheDocument();
    });

    // Switch to stopped session -> Ctrl+Shift+E is ignored
    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: /Stopped/ }));
    fireEvent.keyDown(window, { key: 'E', ctrlKey: true, shiftKey: true });
    expect(screen.queryByLabelText('Files panel')).not.toBeInTheDocument();
  });
});
