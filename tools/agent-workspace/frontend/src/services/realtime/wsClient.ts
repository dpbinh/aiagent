import type { EventEnvelope, WsConnectionState } from '@/types/workspace';

export interface ReconnectingWsOptions {
  path: string;
  onEvent?: (envelope: EventEnvelope) => void;
  onStateChange?: (state: WsConnectionState) => void;
  onReconnect?: () => void;
  heartbeatIntervalMs?: number;
  initialBackoffMs?: number;
  maxBackoffMs?: number;
  maxSeenEventIds?: number;
}

function buildWebSocketUrl(path: string): string {
  if (path.startsWith('ws://') || path.startsWith('wss://')) {
    return path;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${protocol}//${window.location.host}${normalizedPath}`;
}

export class ReconnectingWsClient {
  private readonly options: Required<
    Pick<
      ReconnectingWsOptions,
      'heartbeatIntervalMs' | 'initialBackoffMs' | 'maxBackoffMs' | 'maxSeenEventIds'
    >
  > &
    ReconnectingWsOptions;

  private ws: WebSocket | null = null;
  private state: WsConnectionState = 'DISCONNECTED';
  private closedManually = false;
  private hasConnectedOnce = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private seenEventIds: Set<string> = new Set();

  constructor(options: ReconnectingWsOptions) {
    this.options = {
      heartbeatIntervalMs: 25_000,
      initialBackoffMs: 1_000,
      maxBackoffMs: 15_000,
      maxSeenEventIds: 500,
      ...options,
    };
  }

  getState(): WsConnectionState {
    return this.state;
  }

  connect(): void {
    this.closedManually = false;
    this.clearReconnectTimer();
    this.openSocket();
  }

  disconnect(): void {
    this.closedManually = true;
    this.clearReconnectTimer();
    this.clearHeartbeat();
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      if (
        this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING
      ) {
        this.ws.close(1000, 'Client disconnected');
      }
      this.ws = null;
    }
    this.setState('DISCONNECTED');
  }

  private openSocket(): void {
    if (this.closedManually) return;

    this.setState('CONNECTING');
    const url = buildWebSocketUrl(this.options.path);

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || this.closedManually) return;
      const isReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.reconnectAttempts = 0;
      this.setState('CONNECTED');
      this.startHeartbeat();
      if (isReconnect) {
        this.options.onReconnect?.();
      }
    };

    socket.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      try {
        const parsed = JSON.parse(event.data) as Record<string, unknown>;
        if (parsed.type === 'pong') {
          return;
        }
        if (typeof parsed.eventId === 'string' && typeof parsed.eventType === 'string') {
          if (this.seenEventIds.has(parsed.eventId)) {
            return;
          }
          this.trackEventId(parsed.eventId);
          this.options.onEvent?.(parsed as unknown as EventEnvelope);
        }
      } catch {
        // Ignore malformed non-JSON frames
      }
    };

    socket.onerror = () => {
      // onclose will handle reconnection
    };

    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null;
      }
      this.clearHeartbeat();
      if (!this.closedManually) {
        this.setState('DISCONNECTED');
        this.scheduleReconnect();
      }
    };
  }

  private trackEventId(eventId: string): void {
    this.seenEventIds.add(eventId);
    if (this.seenEventIds.size > this.options.maxSeenEventIds) {
      const oldest = this.seenEventIds.values().next().value;
      if (oldest) {
        this.seenEventIds.delete(oldest);
      }
    }
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // Ignore send errors; socket will close and trigger reconnect
        }
      }
    }, this.options.heartbeatIntervalMs);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually) return;
    this.clearReconnectTimer();
    const delay = Math.min(
      this.options.initialBackoffMs * 2 ** this.reconnectAttempts,
      this.options.maxBackoffMs
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.openSocket();
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private setState(next: WsConnectionState): void {
    if (this.state !== next) {
      this.state = next;
      this.options.onStateChange?.(next);
    }
  }
}

export function createWorkspaceWsClient(
  workspaceId: string,
  callbacks: Omit<ReconnectingWsOptions, 'path'>
): ReconnectingWsClient {
  return new ReconnectingWsClient({
    ...callbacks,
    path: `/ws/workspaces/${encodeURIComponent(workspaceId)}`,
  });
}

export function createSessionWsClient(
  sessionId: string,
  callbacks: Omit<ReconnectingWsOptions, 'path'>
): ReconnectingWsClient {
  return new ReconnectingWsClient({
    ...callbacks,
    path: `/ws/sessions/${encodeURIComponent(sessionId)}`,
  });
}
