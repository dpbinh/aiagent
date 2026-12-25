import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useCallback, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSession } from './helpers';

const mockTerminals: Array<{
  onDataCb?: (data: string) => void;
  write: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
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
    onData = (cb: (data: string) => void) => {
      this.onDataCb = cb;
      return { dispose: vi.fn() };
    };
    onBinary = () => ({ dispose: vi.fn() });
    onDataCb?: (data: string) => void;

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

import {
  TerminalPane,
  type TerminalPaneHandle,
  applyCtrlLatch,
} from '../src/components/TerminalPane';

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

describe('TerminalPane', () => {
  const originalWs = globalThis.WebSocket;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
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

  it('applyCtrlLatch converts letters only when latched', () => {
    expect(applyCtrlLatch('c', true)).toEqual({ data: '\x03', consumed: true });
    expect(applyCtrlLatch('A', true)).toEqual({ data: '\x01', consumed: true });
    expect(applyCtrlLatch('z', false)).toEqual({ data: 'z', consumed: false });
    expect(applyCtrlLatch('\x1b', true)).toEqual({ data: '\x1b', consumed: false });
  });

  it('applies ctrl latch once and clears after sending a letter', () => {
    const paneRef = createRef<TerminalPaneHandle>();
    const onConsumeCtrlLatch = vi.fn();

    function Harness() {
      const [ctrlLatched, setCtrlLatched] = useState(true);
      const handleConsume = useCallback(() => {
        onConsumeCtrlLatch();
        setCtrlLatched(false);
      }, []);
      return (
        <TerminalPane
          ref={paneRef}
          session={makeSession()}
          visible={true}
          ctrlLatched={ctrlLatched}
          onConsumeCtrlLatch={handleConsume}
          onRestart={vi.fn()}
        />
      );
    }

    render(<Harness />);
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.(new Event('open'));
    });

    const sentBytes = () =>
      ws.send.mock.calls
        .map((call) => call[0])
        .filter((arg): arg is ArrayBufferView => ArrayBuffer.isView(arg))
        .map((bytes) => new TextDecoder().decode(bytes));

    // First letter via imperative sendInput consumes latch once
    act(() => {
      paneRef.current?.sendInput('c');
    });
    expect(onConsumeCtrlLatch).toHaveBeenCalledTimes(1);
    expect(sentBytes()).toEqual(['\x03']);

    // Next letter is sent raw without ctrl conversion
    act(() => {
      mockTerminals[0]?.onDataCb?.('c');
    });
    expect(onConsumeCtrlLatch).toHaveBeenCalledTimes(1);
    expect(sentBytes()).toEqual(['\x03', 'c']);
  });

  it('reconnects after restart even when session.status has not flipped to stopped', async () => {
    const user = userEvent.setup();
    const onRestart = vi.fn().mockResolvedValue(makeSession());

    render(
      <TerminalPane
        session={makeSession({ status: 'open' })}
        visible={true}
        ctrlLatched={false}
        onConsumeCtrlLatch={vi.fn()}
        onRestart={onRestart}
      />,
    );

    expect(MockWebSocket.instances).toHaveLength(1);
    const firstWs = MockWebSocket.instances[0]!;
    act(() => {
      firstWs.onopen?.(new Event('open'));
      firstWs.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type: 'exit' }) }));
    });

    const restartBtn = await screen.findByRole('button', { name: 'Restart' });
    await user.click(restartBtn);

    await waitFor(() => expect(onRestart).toHaveBeenCalledWith('sess123456'));
    await waitFor(() => expect(MockWebSocket.instances).toHaveLength(2));
    expect(screen.queryByRole('button', { name: 'Restart' })).not.toBeInTheDocument();
  });

  it('treats unexpected close with code 1000 as ended', async () => {
    render(
      <TerminalPane
        session={makeSession({ status: 'open' })}
        visible={true}
        ctrlLatched={false}
        onConsumeCtrlLatch={vi.fn()}
        onRestart={vi.fn()}
      />,
    );

    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.(new Event('open'));
      ws.onclose?.(new CloseEvent('close', { code: 1000 }));
    });

    expect(await screen.findByRole('button', { name: 'Restart' })).toBeInTheDocument();
  });

  it('bridges binary input and output between xterm and WebSocket', () => {
    render(
      <TerminalPane
        session={makeSession({ status: 'open' })}
        visible={true}
        ctrlLatched={false}
        onConsumeCtrlLatch={vi.fn()}
        onRestart={vi.fn()}
      />,
    );

    const ws = MockWebSocket.instances[0]!;
    const term = mockTerminals[0]!;
    act(() => {
      ws.onopen?.(new Event('open'));
    });

    // Server -> client binary ArrayBuffer writes Uint8Array to xterm
    const rawBytes = new TextEncoder().encode('hello pty');
    const incoming = new ArrayBuffer(rawBytes.byteLength);
    new Uint8Array(incoming).set(rawBytes);
    act(() => {
      ws.onmessage?.(new MessageEvent('message', { data: incoming }));
    });
    expect(term.write).toHaveBeenCalledTimes(1);
    expect(new TextDecoder().decode(term.write.mock.calls[0]?.[0] as Uint8Array)).toBe('hello pty');

    // Client -> server keystrokes via term.onData send UTF-8 bytes
    act(() => {
      term.onDataCb?.('ls\r');
    });
    const binaryPayloads = ws.send.mock.calls
      .map((call) => call[0])
      .filter((arg): arg is ArrayBufferView => ArrayBuffer.isView(arg))
      .map((bytes) => new TextDecoder().decode(bytes));
    expect(binaryPayloads).toEqual(['ls\r']);
  });

  it('dispatches auth:required on WebSocket close 4401', () => {
    const authListener = vi.fn();
    window.addEventListener('auth:required', authListener);

    try {
      render(
        <TerminalPane
          session={makeSession({ status: 'open' })}
          visible={true}
          ctrlLatched={false}
          onConsumeCtrlLatch={vi.fn()}
          onRestart={vi.fn()}
        />,
      );

      const ws = MockWebSocket.instances[0]!;
      act(() => {
        ws.onopen?.(new Event('open'));
        ws.onclose?.(new CloseEvent('close', { code: 4401 }));
      });

      expect(authListener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('auth:required', authListener);
    }
  });

  it('shows stopped overlay on 4404 close and reconnects on Restart click', async () => {
    const user = userEvent.setup();
    const onRestart = vi.fn().mockResolvedValue(makeSession());

    render(
      <TerminalPane
        session={makeSession({ status: 'open' })}
        visible={true}
        ctrlLatched={false}
        onConsumeCtrlLatch={vi.fn()}
        onRestart={onRestart}
      />,
    );

    const ws1 = MockWebSocket.instances[0]!;
    act(() => {
      ws1.onopen?.(new Event('open'));
      ws1.onclose?.(new CloseEvent('close', { code: 4404, reason: 'stopped' }));
    });

    expect(screen.getByText('Session stopped')).toBeInTheDocument();
    const restartBtn = screen.getByRole('button', { name: 'Restart' });
    await user.click(restartBtn);

    await waitFor(() => expect(onRestart).toHaveBeenCalledWith('sess123456'));
    await waitFor(() => expect(MockWebSocket.instances).toHaveLength(2));
  });

  it('calls term.reset() on WebSocket reconnect after an unexpected drop', () => {
    vi.useFakeTimers();
    try {
      render(
        <TerminalPane
          session={makeSession({ status: 'open' })}
          visible={true}
          ctrlLatched={false}
          onConsumeCtrlLatch={vi.fn()}
          onRestart={vi.fn()}
        />,
      );

      const term = mockTerminals[0]!;
      const ws1 = MockWebSocket.instances[0]!;
      act(() => {
        ws1.onopen?.(new Event('open'));
      });
      expect(term.reset).not.toHaveBeenCalled();

      // Unexpected abnormal close triggers backoff reconnect
      act(() => {
        ws1.onclose?.(new CloseEvent('close', { code: 1006 }));
      });
      expect(screen.getByText('Reconnecting…')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(10_000);
      });

      expect(MockWebSocket.instances).toHaveLength(2);
      const ws2 = MockWebSocket.instances[1]!;
      act(() => {
        ws2.onopen?.(new Event('open'));
      });

      expect(term.reset).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Reconnecting…')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
