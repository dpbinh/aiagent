import { useEffect } from 'react';
import { create } from 'zustand';
import { apiClient } from '@/services/api/client';
import { createSessionWsClient } from '@/services/realtime/wsClient';
import type {
  DeliveryStatus,
  EventEnvelope,
  MessageDto,
  MessageRole,
  PermissionOption,
  PermissionRecord,
  SessionDetailDto,
  SessionStatus,
  WsConnectionState,
} from '@/types/workspace';

export interface SessionChatMessage {
  id: string;
  sessionId: string;
  role: MessageRole;
  content: string;
  deliveryStatus: DeliveryStatus;
  createdAt: string;
  externalMessageId?: string | null;
  errorMessage?: string | null;
}

export interface TerminalLine {
  id: string;
  sequence: number;
  stream: 'stdout' | 'stderr' | string;
  line: string;
  occurredAt: string;
}

export interface SessionRealtimeState {
  sessionId: string;
  detail: SessionDetailDto | null;
  status: SessionStatus | null;
  messages: SessionChatMessage[];
  activities: EventEnvelope[];
  terminalLines: TerminalLine[];
  pendingPermissions: PermissionRecord[];
  lastSequence: number;
  seenEventIds: Set<string>;
  hydratedAgentTails: Map<string, string>;
  hydratedAnonymousAgentContents: string[];
  wsState: WsConnectionState;
  lastFileChangeAt: number;
  isHydrating: boolean;
  hydrationError: string | null;
}

export function createEmptySessionState(sessionId: string): SessionRealtimeState {
  return {
    sessionId,
    detail: null,
    status: null,
    messages: [],
    activities: [],
    terminalLines: [],
    pendingPermissions: [],
    lastSequence: 0,
    seenEventIds: new Set<string>(),
    hydratedAgentTails: new Map<string, string>(),
    hydratedAnonymousAgentContents: [],
    wsState: 'DISCONNECTED',
    lastFileChangeAt: 0,
    isHydrating: false,
    hydrationError: null,
  };
}

function normalizePermissionOptions(raw: unknown): PermissionOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      optionId:
        typeof item.optionId === 'string' && item.optionId.length > 0
          ? item.optionId
          : `opt-${idx}`,
      label:
        typeof item.label === 'string' && item.label.length > 0
          ? item.label
          : String(item.optionId ?? `Option ${idx + 1}`),
      kind: typeof item.kind === 'string' ? item.kind : 'allow',
    }));
}

function toChatMessage(dto: MessageDto): SessionChatMessage {
  return {
    id: dto.id,
    sessionId: dto.sessionId,
    externalMessageId: dto.externalMessageId ?? null,
    role: dto.role,
    content: dto.content,
    deliveryStatus: dto.deliveryStatus,
    createdAt: dto.createdAt,
  };
}

function mergeHydratedMessages(
  serverMessages: MessageDto[],
  existingMessages: SessionChatMessage[]
): SessionChatMessage[] {
  const merged: SessionChatMessage[] = serverMessages.map(toChatMessage);
  const serverIds = new Set(merged.map((m) => m.id));

  for (const existing of existingMessages) {
    if (existing.deliveryStatus === 'FAILED' && !serverIds.has(existing.id)) {
      merged.push(existing);
    }
  }
  return merged;
}

function reduceSessionEvents(
  current: SessionRealtimeState,
  incoming: EventEnvelope[]
): SessionRealtimeState {
  if (incoming.length === 0) return current;

  const newEvents = incoming
    .filter((ev) => Boolean(ev.eventId) && !current.seenEventIds.has(ev.eventId))
    .sort((a, b) => {
      if (a.sequence !== b.sequence) return a.sequence - b.sequence;
      return a.occurredAt.localeCompare(b.occurredAt);
    });

  if (newEvents.length === 0) return current;

  const seenEventIds = new Set(current.seenEventIds);
  const hydratedAgentTails = new Map(current.hydratedAgentTails);
  const hydratedAnonymousAgentContents = [...current.hydratedAnonymousAgentContents];
  const activities = [...current.activities];
  const messages = [...current.messages];
  const terminalLines = [...current.terminalLines];
  let pendingPermissions = [...current.pendingPermissions];
  let status = current.status;
  let detail = current.detail;
  let lastSequence = current.lastSequence;
  let lastFileChangeAt = current.lastFileChangeAt;

  for (const ev of newEvents) {
    seenEventIds.add(ev.eventId);
    if (ev.sequence > lastSequence) {
      lastSequence = ev.sequence;
    }
    activities.push(ev);

    const payload = ev.payload ?? {};

    switch (ev.eventType) {
      case 'SESSION_STARTED': {
        status = 'RUNNING';
        if (detail) {
          detail = {
            ...detail,
            status: 'RUNNING',
            branchName:
              typeof payload.branchName === 'string' ? payload.branchName : detail.branchName,
            workspacePath:
              typeof payload.workspacePath === 'string'
                ? payload.workspacePath
                : detail.workspacePath,
            processId:
              typeof payload.processId === 'number' ? payload.processId : detail.processId,
            lastActivityAt: ev.occurredAt,
          };
        }
        break;
      }

      case 'SESSION_STATUS_CHANGED': {
        if (typeof payload.status === 'string' && payload.status.length > 0) {
          status = payload.status as SessionStatus;
          if (detail) {
            detail = {
              ...detail,
              status,
              lastActivityAt: ev.occurredAt,
            };
          }
        }
        break;
      }

      case 'USER_MESSAGE': {
        const messageId =
          typeof payload.messageId === 'string' && payload.messageId.length > 0
            ? payload.messageId
            : ev.eventId;
        const text = typeof payload.text === 'string' ? payload.text : '';
        const deliveryStatus = (
          typeof payload.deliveryStatus === 'string' ? payload.deliveryStatus : 'SENT'
        ) as DeliveryStatus;

        const existingIndex = messages.findIndex(
          (m) =>
            m.id === messageId ||
            (m.role === 'USER' && m.deliveryStatus === 'PENDING' && m.content === text)
        );
        const nextMsg: SessionChatMessage = {
          id: messageId,
          sessionId: ev.sessionId ?? current.sessionId,
          role: 'USER',
          content: text,
          deliveryStatus,
          createdAt: ev.occurredAt,
        };
        if (existingIndex >= 0) {
          messages[existingIndex] = nextMsg;
        } else {
          messages.push(nextMsg);
        }
        break;
      }

      case 'AGENT_MESSAGE': {
        const text = typeof payload.text === 'string' ? payload.text : '';
        if (!text) break;
        const externalMessageId =
          typeof payload.messageId === 'string' && payload.messageId.trim().length > 0
            ? payload.messageId
            : null;

        if (externalMessageId) {
          const remainingTail = hydratedAgentTails.get(externalMessageId);
          if (remainingTail !== undefined) {
            if (remainingTail.startsWith(text)) {
              const nextTail = remainingTail.slice(text.length);
              if (nextTail.length > 0) {
                hydratedAgentTails.set(externalMessageId, nextTail);
              } else {
                hydratedAgentTails.delete(externalMessageId);
              }
              break;
            }
            if (text.startsWith(remainingTail)) {
              hydratedAgentTails.delete(externalMessageId);
              const extra = text.slice(remainingTail.length);
              if (!extra) break;
              const existingIdx = messages.findIndex(
                (m) =>
                  m.role === 'AGENT' &&
                  (m.externalMessageId === externalMessageId || m.id === externalMessageId)
              );
              if (existingIdx >= 0) {
                const existing = messages[existingIdx];
                messages[existingIdx] = {
                  ...existing,
                  content: existing.content + extra,
                };
              }
              break;
            }
          }

          const existingIdx = messages.findIndex(
            (m) =>
              m.role === 'AGENT' &&
              (m.externalMessageId === externalMessageId || m.id === externalMessageId)
          );
          if (existingIdx >= 0) {
            const existing = messages[existingIdx];
            messages[existingIdx] = {
              ...existing,
              content: existing.content + text,
            };
            break;
          }
        } else {
          const anonIdx = hydratedAnonymousAgentContents.indexOf(text);
          if (anonIdx >= 0) {
            hydratedAnonymousAgentContents.splice(anonIdx, 1);
            break;
          }
        }

        messages.push({
          id: externalMessageId ?? ev.eventId,
          sessionId: ev.sessionId ?? current.sessionId,
          role: 'AGENT',
          content: text,
          deliveryStatus: 'SENT',
          createdAt: ev.occurredAt,
          externalMessageId,
        });
        break;
      }

      case 'COMMAND_OUTPUT': {
        const stream = typeof payload.stream === 'string' ? payload.stream : 'stdout';
        const line = typeof payload.line === 'string' ? payload.line : '';
        terminalLines.push({
          id: ev.eventId,
          sequence: ev.sequence,
          stream,
          line,
          occurredAt: ev.occurredAt,
        });
        break;
      }

      case 'PERMISSION_REQUESTED': {
        const requestId =
          typeof payload.requestId === 'string' && payload.requestId.length > 0
            ? payload.requestId
            : ev.eventId;
        const alreadyPending = pendingPermissions.some((p) => p.requestId === requestId);
        if (!alreadyPending) {
          pendingPermissions.push({
            requestId,
            title:
              typeof payload.title === 'string' && payload.title.length > 0
                ? payload.title
                : 'Permission Requested',
            description:
              typeof payload.description === 'string' ? payload.description : null,
            toolName: typeof payload.toolName === 'string' ? payload.toolName : null,
            options: normalizePermissionOptions(payload.options),
            status: 'PENDING',
            decision: null,
            selectedOptionId: null,
            note: null,
            requestedAt: ev.occurredAt,
            resolvedAt: null,
          });
        }
        if (status === 'RUNNING' || status === 'STARTING') {
          status = 'WAITING_FOR_INPUT';
        }
        break;
      }

      case 'PERMISSION_RESOLVED': {
        const requestId = typeof payload.requestId === 'string' ? payload.requestId : null;
        if (requestId) {
          pendingPermissions = pendingPermissions.filter((p) => p.requestId !== requestId);
        }
        break;
      }

      case 'FILE_CHANGED': {
        lastFileChangeAt += 1;
        break;
      }

      case 'SESSION_COMPLETED': {
        status = 'COMPLETED';
        lastFileChangeAt += 1;
        if (detail) {
          detail = {
            ...detail,
            status: 'COMPLETED',
            endedAt: ev.occurredAt,
            lastActivityAt: ev.occurredAt,
          };
        }
        break;
      }

      case 'SESSION_FAILED': {
        status = 'FAILED';
        if (detail) {
          detail = {
            ...detail,
            status: 'FAILED',
            endedAt: ev.occurredAt,
            lastActivityAt: ev.occurredAt,
            errorCode:
              typeof payload.errorCode === 'string' ? payload.errorCode : detail.errorCode,
            errorMessage:
              typeof payload.errorMessage === 'string'
                ? payload.errorMessage
                : detail.errorMessage,
          };
        }
        break;
      }

      case 'SESSION_DISCONNECTED': {
        status = 'DISCONNECTED';
        if (detail) {
          detail = {
            ...detail,
            status: 'DISCONNECTED',
            lastActivityAt: ev.occurredAt,
          };
        }
        break;
      }

      default:
        break;
    }
  }

  activities.sort((a, b) => {
    if (a.sequence !== b.sequence) return a.sequence - b.sequence;
    return a.occurredAt.localeCompare(b.occurredAt);
  });

  return {
    ...current,
    detail,
    status,
    messages,
    activities,
    terminalLines,
    pendingPermissions,
    lastSequence,
    seenEventIds,
    hydratedAgentTails,
    hydratedAnonymousAgentContents,
    lastFileChangeAt,
  };
}

interface SessionStoreState {
  sessions: Record<string, SessionRealtimeState>;
  hydrateSession: (detail: SessionDetailDto) => void;
  setHydrating: (sessionId: string, isHydrating: boolean, error?: string | null) => void;
  applyEvents: (sessionId: string, events: EventEnvelope[]) => void;
  addOptimisticMessage: (sessionId: string, localId: string, content: string) => void;
  markOptimisticMessageSent: (
    sessionId: string,
    localId: string,
    serverMessage: MessageDto
  ) => void;
  markOptimisticMessageFailed: (
    sessionId: string,
    localId: string,
    errorMessage?: string
  ) => void;
  removeOptimisticMessage: (sessionId: string, localId: string) => void;
  clearTerminalView: (sessionId: string) => void;
  setWsState: (sessionId: string, wsState: WsConnectionState) => void;
  resetSession: (sessionId?: string) => void;
}

export const useSessionStore = create<SessionStoreState>((set) => ({
  sessions: {},

  hydrateSession: (detail) =>
    set((state) => {
      const existing = state.sessions[detail.id] ?? createEmptySessionState(detail.id);
      const pendingPermissions =
        detail.pendingPermissions && detail.pendingPermissions.length > 0
          ? detail.pendingPermissions
          : (detail.permissions ?? []).filter((p) => p.status === 'PENDING');

      const existingAgentByExternalId = new Map<string, string>();
      for (const msg of existing.messages) {
        if (msg.role === 'AGENT' && msg.externalMessageId) {
          existingAgentByExternalId.set(msg.externalMessageId, msg.content);
        }
      }

      const hydratedAgentTails = new Map<string, string>();
      const hydratedAnonymousAgentContents: string[] = [];
      for (const dto of detail.messages ?? []) {
        if (dto.role !== 'AGENT' || !dto.content) continue;
        if (dto.externalMessageId) {
          const prevContent = existingAgentByExternalId.get(dto.externalMessageId) ?? '';
          if (dto.content.startsWith(prevContent)) {
            const tail = dto.content.slice(prevContent.length);
            if (tail.length > 0) {
              hydratedAgentTails.set(dto.externalMessageId, tail);
            }
          } else {
            hydratedAgentTails.set(dto.externalMessageId, dto.content);
          }
        } else {
          hydratedAnonymousAgentContents.push(dto.content);
        }
      }

      return {
        sessions: {
          ...state.sessions,
          [detail.id]: {
            ...existing,
            detail,
            status: detail.status,
            messages: mergeHydratedMessages(detail.messages ?? [], existing.messages),
            pendingPermissions,
            hydratedAgentTails,
            hydratedAnonymousAgentContents,
            isHydrating: false,
            hydrationError: null,
          },
        },
      };
    }),

  setHydrating: (sessionId, isHydrating, error = null) =>
    set((state) => {
      const existing = state.sessions[sessionId] ?? createEmptySessionState(sessionId);
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            isHydrating,
            hydrationError: error,
          },
        },
      };
    }),

  applyEvents: (sessionId, events) =>
    set((state) => {
      const existing = state.sessions[sessionId] ?? createEmptySessionState(sessionId);
      const next = reduceSessionEvents(existing, events);
      if (next === existing) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: next,
        },
      };
    }),

  addOptimisticMessage: (sessionId, localId, content) =>
    set((state) => {
      const existing = state.sessions[sessionId] ?? createEmptySessionState(sessionId);
      const optimistic: SessionChatMessage = {
        id: localId,
        sessionId,
        role: 'USER',
        content,
        deliveryStatus: 'PENDING',
        createdAt: new Date().toISOString(),
      };
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            messages: [...existing.messages, optimistic],
          },
        },
      };
    }),

  markOptimisticMessageSent: (sessionId, localId, serverMessage) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing) return state;

      const hasServerAlready = existing.messages.some((m) => m.id === serverMessage.id);
      const nextMessages = hasServerAlready
        ? existing.messages.filter((m) => m.id !== localId)
        : existing.messages.map((m) =>
            m.id === localId ? toChatMessage(serverMessage) : m
          );

      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            messages: nextMessages,
          },
        },
      };
    }),

  markOptimisticMessageFailed: (sessionId, localId, errorMessage) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            messages: existing.messages.map((m) =>
              m.id === localId
                ? {
                    ...m,
                    deliveryStatus: 'FAILED',
                    errorMessage: errorMessage ?? 'Failed to deliver message',
                  }
                : m
            ),
          },
        },
      };
    }),

  removeOptimisticMessage: (sessionId, localId) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            messages: existing.messages.filter((m) => m.id !== localId),
          },
        },
      };
    }),

  clearTerminalView: (sessionId) =>
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            terminalLines: [],
          },
        },
      };
    }),

  setWsState: (sessionId, wsState) =>
    set((state) => {
      const existing = state.sessions[sessionId] ?? createEmptySessionState(sessionId);
      if (existing.wsState === wsState) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            wsState,
          },
        },
      };
    }),

  resetSession: (sessionId) =>
    set((state) => {
      if (!sessionId) {
        return { sessions: {} };
      }
      const next = { ...state.sessions };
      delete next[sessionId];
      return { sessions: next };
    }),
}));

export function useSessionStream(sessionId: string | null) {
  const sessionState = useSessionStore((state) =>
    sessionId ? state.sessions[sessionId] : undefined
  );

  useEffect(() => {
    if (!sessionId) return;

    let cancelled = false;
    const store = useSessionStore.getState();

    const catchUpEvents = async () => {
      const currentLastSeq = useSessionStore.getState().sessions[sessionId]?.lastSequence ?? 0;
      const events = await apiClient.getSessionEvents(sessionId, currentLastSeq, 500);
      if (!cancelled) {
        useSessionStore.getState().applyEvents(sessionId, events);
      }
    };

    const hydrate = async () => {
      store.setHydrating(sessionId, true, null);
      try {
        const detail = await apiClient.getSession(sessionId);
        if (cancelled) return;
        useSessionStore.getState().hydrateSession(detail);
        await catchUpEvents();
      } catch (err) {
        if (!cancelled) {
          useSessionStore
            .getState()
            .setHydrating(
              sessionId,
              false,
              err instanceof Error ? err.message : 'Failed to load session'
            );
        }
      }
    };

    void hydrate();

    const wsClient = createSessionWsClient(sessionId, {
      onStateChange: (wsState) => {
        if (!cancelled) {
          useSessionStore.getState().setWsState(sessionId, wsState);
        }
      },
      onEvent: (envelope) => {
        if (!cancelled) {
          useSessionStore.getState().applyEvents(sessionId, [envelope]);
        }
      },
      onReconnect: () => {
        if (cancelled) return;
        void (async () => {
          try {
            const detail = await apiClient.getSession(sessionId);
            if (!cancelled) {
              useSessionStore.getState().hydrateSession(detail);
            }
            await catchUpEvents();
          } catch {
            // Reconnect catch-up failure will be retried on next reconnect or manual refresh
          }
        })();
      },
    });

    wsClient.connect();

    return () => {
      cancelled = true;
      wsClient.disconnect();
    };
  }, [sessionId]);

  return sessionState ?? (sessionId ? createEmptySessionState(sessionId) : null);
}
