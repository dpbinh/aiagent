import type { Session, TermClientMsg, TermServerMsg } from '@agy-web/shared';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { notifyAuthRequired } from '../api';
import { nextBackoffMs } from '../backoff';

const RESIZE_DEBOUNCE_MS = 100;
const PING_INTERVAL_MS = 25_000;

export function applyCtrlLatch(
  data: string,
  latched: boolean,
): { data: string; consumed: boolean } {
  if (!latched) {
    return { data, consumed: false };
  }
  if (/^[a-zA-Z]$/.test(data)) {
    const code = data.toLowerCase().charCodeAt(0) - 96;
    return { data: String.fromCharCode(code), consumed: true };
  }
  return { data, consumed: false };
}

export interface TerminalPaneHandle {
  sendInput: (data: string) => void;
  focus: () => void;
}

export interface TerminalPaneProps {
  session: Session;
  visible: boolean;
  ctrlLatched: boolean;
  onConsumeCtrlLatch: () => void;
  onRestart: (id: string) => Promise<unknown>;
}

export const TerminalPane = forwardRef<TerminalPaneHandle, TerminalPaneProps>(
  function TerminalPane({ session, visible, ctrlLatched, onConsumeCtrlLatch, onRestart }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const termRef = useRef<Terminal | null>(null);
    const fitAddonRef = useRef<FitAddon | null>(null);
    const wsRef = useRef<WebSocket | null>(null);
    const lastSizeRef = useRef<{ cols: number; rows: number }>({ cols: 0, rows: 0 });
    const statusRef = useRef(session.status);
    statusRef.current = session.status;

    const visibleRef = useRef(visible);
    visibleRef.current = visible;

    const ctrlLatchedRef = useRef(ctrlLatched);
    ctrlLatchedRef.current = ctrlLatched;

    const [reconnecting, setReconnecting] = useState(false);
    const [ended, setEnded] = useState(session.status === 'stopped');
    const [restarting, setRestarting] = useState(false);
    const [reconnectNonce, setReconnectNonce] = useState(0);
    const [errorToast, setErrorToast] = useState<string | null>(null);

    const sendBinaryInput = useCallback((raw: string) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const bytes = new TextEncoder().encode(raw);
      ws.send(bytes);
    }, []);

    const sendResizeIfChanged = useCallback((force = false) => {
      const term = termRef.current;
      const ws = wsRef.current;
      if (!term || !ws || ws.readyState !== WebSocket.OPEN) return;
      const { cols, rows } = term;
      if (
        !force &&
        lastSizeRef.current.cols === cols &&
        lastSizeRef.current.rows === rows
      ) {
        return;
      }
      lastSizeRef.current = { cols, rows };
      const msg: TermClientMsg = { type: 'resize', cols, rows };
      ws.send(JSON.stringify(msg));
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        sendInput: (raw: string) => {
          const { data, consumed } = applyCtrlLatch(raw, ctrlLatchedRef.current);
          if (consumed) {
            ctrlLatchedRef.current = false;
            onConsumeCtrlLatch();
          }
          sendBinaryInput(data);
        },
        focus: () => {
          termRef.current?.focus();
        },
      }),
      [onConsumeCtrlLatch, sendBinaryInput],
    );

    // Initialize xterm once per mounted pane
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const isMobile = window.innerWidth < 768;
      const term = new Terminal({
        fontFamily: 'ui-monospace, Menlo, monospace',
        fontSize: isMobile ? 13 : 14,
        scrollback: 5000,
        cursorBlink: true,
        allowProposedApi: false,
        theme: {
          background: '#09090b',
          foreground: '#e4e4e7',
          cursor: '#34d399',
          selectionBackground: '#3f3f46',
        },
      });

      const fitAddon = new FitAddon();
      const webLinksAddon = new WebLinksAddon();
      term.loadAddon(fitAddon);
      term.loadAddon(webLinksAddon);
      term.open(container);
      fitAddon.fit();

      termRef.current = term;
      fitAddonRef.current = fitAddon;

      const dataSub = term.onData((raw) => {
        const { data, consumed } = applyCtrlLatch(raw, ctrlLatchedRef.current);
        if (consumed) {
          ctrlLatchedRef.current = false;
          onConsumeCtrlLatch();
        }
        sendBinaryInput(data);
      });

      const binarySub = term.onBinary((raw) => {
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
        ws.send(bytes);
      });

      let resizeTimer: number | undefined;
      const observer = new ResizeObserver(() => {
        if (!visibleRef.current) return;
        if (resizeTimer !== undefined) {
          window.clearTimeout(resizeTimer);
        }
        resizeTimer = window.setTimeout(() => {
          fitAddon.fit();
          sendResizeIfChanged();
        }, RESIZE_DEBOUNCE_MS);
      });
      observer.observe(container);

      return () => {
        if (resizeTimer !== undefined) {
          window.clearTimeout(resizeTimer);
        }
        observer.disconnect();
        dataSub.dispose();
        binarySub.dispose();
        term.dispose();
        termRef.current = null;
        fitAddonRef.current = null;
      };
    }, [onConsumeCtrlLatch, sendBinaryInput, sendResizeIfChanged]);

    // Refit and focus when pane becomes visible
    useEffect(() => {
      if (!visible) return;
      const raf = window.requestAnimationFrame(() => {
        fitAddonRef.current?.fit();
        sendResizeIfChanged();
        termRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }, [visible, sendResizeIfChanged]);

    // Manage WebSocket connection based on session.status
    useEffect(() => {
      if (session.status === 'stopped') {
        setEnded(true);
        setReconnecting(false);
        if (wsRef.current) {
          wsRef.current.close(1000);
          wsRef.current = null;
        }
        return;
      }

      setEnded(false);

      let disposed = false;
      let attempt = 0;
      let hasConnectedOnce = false;
      let reconnectTimer: number | undefined;
      let pingTimer: number | undefined;

      const clearTimers = () => {
        if (reconnectTimer !== undefined) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = undefined;
        }
        if (pingTimer !== undefined) {
          window.clearInterval(pingTimer);
          pingTimer = undefined;
        }
      };

      const connect = () => {
        if (disposed || statusRef.current === 'stopped') return;

        const term = termRef.current;
        const cols = term?.cols || 120;
        const rows = term?.rows || 40;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${proto}//${window.location.host}/ws/sessions/${encodeURIComponent(session.id)}?cols=${cols}&rows=${rows}`;

        const ws = new WebSocket(url);
        ws.binaryType = 'arraybuffer';
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            ws.close(1000);
            return;
          }
          if (hasConnectedOnce) {
            termRef.current?.reset();
          }
          hasConnectedOnce = true;
          attempt = 0;
          setReconnecting(false);
          setEnded(false);

          fitAddonRef.current?.fit();
          sendResizeIfChanged(true);
          if (visibleRef.current) {
            termRef.current?.focus();
          }

          pingTimer = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              const pingMsg: TermClientMsg = { type: 'ping' };
              ws.send(JSON.stringify(pingMsg));
            }
          }, PING_INTERVAL_MS);
        };

        ws.onmessage = (event) => {
          if (event.data instanceof ArrayBuffer) {
            termRef.current?.write(new Uint8Array(event.data));
            return;
          }
          if (typeof event.data === 'string') {
            try {
              const msg = JSON.parse(event.data) as TermServerMsg;
              if (msg.type === 'exit') {
                setEnded(true);
                setReconnecting(false);
              } else if (msg.type === 'error') {
                setErrorToast(msg.message);
              }
            } catch {
              // ignore invalid control frames
            }
          }
        };

        ws.onclose = (event) => {
          clearTimers();
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (disposed) return;

          if (event.code === 4401) {
            notifyAuthRequired();
            return;
          }
          if (event.code === 4404 || event.code === 1000 || statusRef.current === 'stopped') {
            setEnded(true);
            setReconnecting(false);
            return;
          }

          setReconnecting(true);
          const delay = nextBackoffMs(attempt);
          attempt += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        };

        ws.onerror = () => {
          // Let onclose handle backoff
        };
      };

      connect();

      return () => {
        disposed = true;
        clearTimers();
        if (wsRef.current) {
          wsRef.current.close(1000);
          wsRef.current = null;
        }
      };
    }, [session.id, session.status, reconnectNonce, sendResizeIfChanged]);

    async function handleRestartClick() {
      if (restarting) return;
      setRestarting(true);
      setErrorToast(null);
      try {
        await onRestart(session.id);
        setEnded(false);
        setReconnectNonce((n) => n + 1);
      } catch (err) {
        setErrorToast(err instanceof Error ? err.message : 'Failed to restart session');
      } finally {
        setRestarting(false);
      }
    }

    const showStoppedOverlay = ended || session.status === 'stopped';

    return (
      <div className="relative flex-1 min-h-0 w-full bg-zinc-950">
        <div ref={containerRef} className="h-full w-full p-1" />

        {reconnecting && !showStoppedOverlay && (
          <div className="pointer-events-none absolute top-3 right-3 rounded-md border border-amber-800/80 bg-amber-950/90 px-2.5 py-1 text-xs font-medium text-amber-200 shadow">
            Reconnecting…
          </div>
        )}

        {errorToast && (
          <div
            role="alert"
            className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-md border border-red-800 bg-red-950/95 px-3 py-1.5 text-xs text-red-200 shadow-lg"
          >
            <span>{errorToast}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setErrorToast(null)}
              className="text-red-400 hover:text-red-100"
            >
              ×
            </button>
          </div>
        )}

        {showStoppedOverlay && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950/80 backdrop-blur-[1px]">
            <p className="text-sm font-medium text-zinc-200">Session stopped</p>
            <button
              type="button"
              onClick={() => void handleRestartClick()}
              disabled={restarting}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 disabled:opacity-50"
            >
              {restarting ? 'Restarting…' : 'Restart'}
            </button>
          </div>
        )}
      </div>
    );
  },
);
