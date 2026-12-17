import { generateUuid } from '@/lib/utils';
import type {
  ApiErrorResponse,
  BoardResponse,
  ChangedFile,
  CreateRepositoryRequest,
  CreateSessionRequest,
  CreateTaskRequest,
  EventEnvelope,
  GitDiffResult,
  GitStatusInfo,
  MessageDto,
  RepositoryDto,
  ResolvePermissionRequest,
  SendMessageRequest,
  SessionDetailDto,
  SessionSummaryDto,
  TaskDto,
  TransitionTaskRequest,
  TransitionTaskResponse,
  UpdateRepositoryRequest,
  UpdateTaskRequest,
  UpdateWorkspaceSettingsRequest,
  WorkspaceSettingsDto,
} from '@/types/workspace';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly correlationId?: string;
  readonly details?: Record<string, string>;

  constructor(status: number, body: Partial<ApiErrorResponse>, fallbackMessage: string) {
    super(body.message || fallbackMessage);
    this.name = 'ApiError';
    this.status = status;
    this.code = body.code || `HTTP_${status}`;
    this.correlationId = body.correlationId;
    this.details = body.details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let errorBody: Partial<ApiErrorResponse> = {};
    try {
      errorBody = (await response.json()) as Partial<ApiErrorResponse>;
    } catch {
      // Ignore JSON parse failures on non-JSON error responses
    }
    throw new ApiError(
      response.status,
      errorBody,
      `Request failed with status ${response.status}`
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const apiClient = {
  // Board & Tasks
  getBoard(boardId = 'default'): Promise<BoardResponse> {
    return request<BoardResponse>(`/api/boards/${encodeURIComponent(boardId)}`);
  },

  createTask(payload: CreateTaskRequest): Promise<TaskDto> {
    return request<TaskDto>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getTask(taskId: string): Promise<TaskDto> {
    return request<TaskDto>(`/api/tasks/${encodeURIComponent(taskId)}`);
  },

  updateTask(taskId: string, payload: UpdateTaskRequest): Promise<TaskDto> {
    return request<TaskDto>(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  transitionTask(
    taskId: string,
    payload: TransitionTaskRequest
  ): Promise<TransitionTaskResponse> {
    const body: TransitionTaskRequest = {
      ...payload,
      idempotencyKey: payload.idempotencyKey || generateUuid(),
    };
    return request<TransitionTaskResponse>(
      `/api/tasks/${encodeURIComponent(taskId)}/transition`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );
  },

  // Sessions
  listTaskSessions(taskId: string): Promise<SessionSummaryDto[]> {
    return request<SessionSummaryDto[]>(
      `/api/tasks/${encodeURIComponent(taskId)}/sessions`
    );
  },

  createSession(
    taskId: string,
    payload?: CreateSessionRequest
  ): Promise<SessionDetailDto> {
    return request<SessionDetailDto>(
      `/api/tasks/${encodeURIComponent(taskId)}/sessions`,
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    );
  },

  getSession(sessionId: string): Promise<SessionDetailDto> {
    return request<SessionDetailDto>(`/api/sessions/${encodeURIComponent(sessionId)}`);
  },

  sendMessage(sessionId: string, payload: SendMessageRequest): Promise<MessageDto> {
    return request<MessageDto>(
      `/api/sessions/${encodeURIComponent(sessionId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  resolvePermission(
    sessionId: string,
    payload: ResolvePermissionRequest
  ): Promise<SessionDetailDto> {
    return request<SessionDetailDto>(
      `/api/sessions/${encodeURIComponent(sessionId)}/permissions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  cancelSession(sessionId: string): Promise<SessionDetailDto> {
    return request<SessionDetailDto>(
      `/api/sessions/${encodeURIComponent(sessionId)}/cancel`,
      {
        method: 'POST',
      }
    );
  },

  resumeSession(sessionId: string): Promise<SessionDetailDto> {
    return request<SessionDetailDto>(
      `/api/sessions/${encodeURIComponent(sessionId)}/resume`,
      {
        method: 'POST',
      }
    );
  },

  getSessionEvents(
    sessionId: string,
    afterSequence = 0,
    limit = 200
  ): Promise<EventEnvelope[]> {
    const params = new URLSearchParams({
      afterSequence: String(afterSequence),
      limit: String(limit),
    });
    return request<EventEnvelope[]>(
      `/api/sessions/${encodeURIComponent(sessionId)}/events?${params.toString()}`
    );
  },

  getChangedFiles(sessionId: string): Promise<ChangedFile[]> {
    return request<ChangedFile[]>(
      `/api/sessions/${encodeURIComponent(sessionId)}/files`
    );
  },

  getDiff(sessionId: string, filePath: string): Promise<GitDiffResult> {
    const params = new URLSearchParams({ path: filePath });
    return request<GitDiffResult>(
      `/api/sessions/${encodeURIComponent(sessionId)}/diff?${params.toString()}`
    );
  },

  getGitInfo(sessionId: string): Promise<GitStatusInfo> {
    return request<GitStatusInfo>(
      `/api/sessions/${encodeURIComponent(sessionId)}/git`
    );
  },

  // Repositories
  listRepositories(): Promise<RepositoryDto[]> {
    return request<RepositoryDto[]>('/api/repositories');
  },

  getRepository(id: string): Promise<RepositoryDto> {
    return request<RepositoryDto>(`/api/repositories/${encodeURIComponent(id)}`);
  },

  createRepository(payload: CreateRepositoryRequest): Promise<RepositoryDto> {
    return request<RepositoryDto>('/api/repositories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateRepository(
    id: string,
    payload: UpdateRepositoryRequest
  ): Promise<RepositoryDto> {
    return request<RepositoryDto>(`/api/repositories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteRepository(id: string): Promise<void> {
    return request<void>(`/api/repositories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // Settings
  getSettings(): Promise<WorkspaceSettingsDto> {
    return request<WorkspaceSettingsDto>('/api/settings');
  },

  updateSettings(
    payload: UpdateWorkspaceSettingsRequest
  ): Promise<WorkspaceSettingsDto> {
    return request<WorkspaceSettingsDto>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
};
