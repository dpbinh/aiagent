import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { apiClient } from '@/services/api/client';
import { createWorkspaceWsClient } from '@/services/realtime/wsClient';
import type {
  BoardResponse,
  CreateRepositoryRequest,
  CreateTaskRequest,
  EventEnvelope,
  SessionStatus,
  TransitionTaskRequest,
  UpdateRepositoryRequest,
  UpdateTaskRequest,
  UpdateWorkspaceSettingsRequest,
  WsConnectionState,
} from '@/types/workspace';

interface WorkspaceRealtimeState {
  wsState: WsConnectionState;
  selectedRepositoryId: string;
  setWsState: (state: WsConnectionState) => void;
  setSelectedRepositoryId: (repositoryId: string) => void;
}

export const useWorkspaceRealtimeStore = create<WorkspaceRealtimeState>((set) => ({
  wsState: 'DISCONNECTED',
  selectedRepositoryId: 'ALL',
  setWsState: (wsState) => set({ wsState }),
  setSelectedRepositoryId: (selectedRepositoryId) => set({ selectedRepositoryId }),
}));

export const queryKeys = {
  board: (boardId = 'default') => ['board', boardId] as const,
  task: (taskId: string) => ['task', taskId] as const,
  repositories: ['repositories'] as const,
  settings: ['settings'] as const,
};

export function useBoardQuery(boardId = 'default') {
  return useQuery({
    queryKey: queryKeys.board(boardId),
    queryFn: () => apiClient.getBoard(boardId),
  });
}

export function useRepositoriesQuery() {
  return useQuery({
    queryKey: queryKeys.repositories,
    queryFn: () => apiClient.listRepositories(),
  });
}

export function useSettingsQuery() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => apiClient.getSettings(),
  });
}

export function useCreateTaskMutation(boardId = 'default') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateTaskRequest) =>
      apiClient.createTask({ ...payload, boardId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.board(boardId) });
    },
  });
}

export function useUpdateTaskMutation(boardId = 'default') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, payload }: { taskId: string; payload: UpdateTaskRequest }) =>
      apiClient.updateTask(taskId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.board(boardId) });
    },
  });
}

export function useTransitionTaskMutation(boardId = 'default') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      taskId,
      payload,
    }: {
      taskId: string;
      payload: TransitionTaskRequest;
    }) => apiClient.transitionTask(taskId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.board(boardId) });
    },
  });
}

export function useCreateRepositoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateRepositoryRequest) =>
      apiClient.createRepository(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories });
    },
  });
}

export function useUpdateRepositoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateRepositoryRequest }) =>
      apiClient.updateRepository(id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories });
    },
  });
}

export function useDeleteRepositoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.deleteRepository(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories });
    },
  });
}

export function useUpdateSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateWorkspaceSettingsRequest) =>
      apiClient.updateSettings(payload),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.settings, updated);
    },
  });
}

const WORKSPACE_BOARD_EVENT_TYPES = new Set([
  'SESSION_STARTED',
  'SESSION_STATUS_CHANGED',
  'PERMISSION_REQUESTED',
  'PERMISSION_RESOLVED',
  'SESSION_COMPLETED',
  'SESSION_FAILED',
  'SESSION_DISCONNECTED',
]);

function deriveStatusFromEvent(envelope: EventEnvelope): SessionStatus | null {
  if (envelope.eventType === 'SESSION_STATUS_CHANGED') {
    const payloadStatus = envelope.payload?.status;
    return typeof payloadStatus === 'string' && payloadStatus.length > 0
      ? (payloadStatus as SessionStatus)
      : null;
  }
  switch (envelope.eventType) {
    case 'SESSION_STARTED':
      return 'RUNNING';
    case 'PERMISSION_REQUESTED':
      return 'WAITING_FOR_INPUT';
    case 'PERMISSION_RESOLVED':
      return 'RUNNING';
    case 'SESSION_COMPLETED':
      return 'COMPLETED';
    case 'SESSION_FAILED':
      return 'FAILED';
    case 'SESSION_DISCONNECTED':
      return 'DISCONNECTED';
    default:
      return null;
  }
}

export function applyWorkspaceEventToBoard(
  board: BoardResponse,
  envelope: EventEnvelope
): BoardResponse {
  if (!envelope.taskId || !WORKSPACE_BOARD_EVENT_TYPES.has(envelope.eventType)) {
    return board;
  }
  const nextStatus = deriveStatusFromEvent(envelope);
  const provider =
    typeof envelope.payload?.provider === 'string'
      ? envelope.payload.provider
      : undefined;

  let changed = false;
  const columns = board.columns.map((column) => {
    let colChanged = false;
    const tasks = column.tasks.map((task) => {
      if (task.id !== envelope.taskId) return task;
      colChanged = true;
      changed = true;
      const existing = task.activeSession;
      const status = nextStatus ?? existing?.status ?? 'RUNNING';
      const needsAttention =
        status === 'WAITING_FOR_INPUT' || envelope.eventType === 'PERMISSION_REQUESTED';
      return {
        ...task,
        activeSessionId: envelope.sessionId ?? task.activeSessionId,
        activeSession: {
          sessionId: envelope.sessionId ?? existing?.sessionId ?? '',
          status,
          provider: provider ?? existing?.provider ?? 'ANTIGRAVITY',
          lastActivityAt: envelope.occurredAt,
          needsAttention,
          branchName:
            typeof envelope.payload?.branchName === 'string'
              ? envelope.payload.branchName
              : existing?.branchName,
        },
      };
    });
    return colChanged ? { ...column, tasks } : column;
  });

  return changed ? { ...board, columns } : board;
}

export function useWorkspaceEvents(workspaceId = 'default', boardId = 'default') {
  const queryClient = useQueryClient();
  const setWsState = useWorkspaceRealtimeStore((s) => s.setWsState);

  useEffect(() => {
    const client = createWorkspaceWsClient(workspaceId, {
      onStateChange: (state) => {
        setWsState(state);
      },
      onEvent: (envelope) => {
        if (!WORKSPACE_BOARD_EVENT_TYPES.has(envelope.eventType)) {
          return;
        }
        queryClient.setQueryData<BoardResponse>(queryKeys.board(boardId), (prev) =>
          prev ? applyWorkspaceEventToBoard(prev, envelope) : prev
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.board(boardId) });
      },
      onReconnect: () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.board(boardId) });
      },
    });

    client.connect();
    return () => {
      client.disconnect();
    };
  }, [workspaceId, boardId, queryClient, setWsState]);
}
