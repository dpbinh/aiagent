export type TaskStatus = 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';

export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export type SessionAction = 'STOP' | 'KEEP_RUNNING';

export type SessionStatus =
  | 'CREATED'
  | 'STARTING'
  | 'RUNNING'
  | 'WAITING_FOR_INPUT'
  | 'COMPLETED'
  | 'FAILED'
  | 'STOPPING'
  | 'STOPPED'
  | 'DISCONNECTED';

export type MessageRole = 'USER' | 'AGENT' | 'SYSTEM';

export type DeliveryStatus = 'PENDING' | 'SENT' | 'FAILED';

export type FileChangeStatus = 'ADDED' | 'MODIFIED' | 'DELETED' | 'RENAMED';

export type EventType =
  | 'SESSION_STARTED'
  | 'SESSION_STATUS_CHANGED'
  | 'USER_MESSAGE'
  | 'AGENT_MESSAGE'
  | 'AGENT_THOUGHT_OR_PROGRESS'
  | 'TOOL_ACTIVITY'
  | 'PERMISSION_REQUESTED'
  | 'PERMISSION_RESOLVED'
  | 'FILE_CHANGED'
  | 'COMMAND_OUTPUT'
  | 'SESSION_COMPLETED'
  | 'SESSION_FAILED'
  | 'SESSION_DISCONNECTED';

export interface ActiveSessionSummary {
  sessionId: string;
  status: SessionStatus;
  provider: string;
  lastActivityAt: string | null;
  needsAttention: boolean;
  branchName?: string | null;
}

export interface TaskDto {
  id: string;
  boardId: string;
  taskKey: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  labels: string[];
  order: number;
  repositoryId: string | null;
  activeSessionId: string | null;
  activeSession: ActiveSessionSummary | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoardColumnDto {
  status: TaskStatus;
  tasks: TaskDto[];
}

export interface BoardResponse {
  boardId: string;
  columns: BoardColumnDto[];
}

export interface CreateTaskRequest {
  boardId?: string;
  title: string;
  description?: string;
  status?: 'BACKLOG' | 'TODO';
  priority?: TaskPriority;
  labels?: string[];
  repositoryId?: string | null;
}

export interface UpdateTaskRequest {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  labels?: string[];
  repositoryId?: string | null;
  order?: number;
}

export interface TransitionTaskRequest {
  targetStatus: TaskStatus;
  order?: number;
  sessionAction?: SessionAction;
  idempotencyKey?: string;
  startSession?: boolean;
}

export interface TransitionTaskResponse {
  task: TaskDto;
  sessionId: string | null;
  idempotentReplay: boolean;
}

export interface AgentCapabilities {
  supportsResume: boolean;
  supportsFork: boolean;
  supportsCancel: boolean;
  supportsStreaming: boolean;
  supportsPermissions: boolean;
}

export interface PermissionOption {
  optionId: string;
  label: string;
  kind: string;
}

export interface PermissionRecord {
  requestId: string;
  title: string;
  description: string | null;
  toolName: string | null;
  options: PermissionOption[];
  status: 'PENDING' | 'APPROVED' | 'DENIED' | string;
  decision: string | null;
  selectedOptionId: string | null;
  note: string | null;
  requestedAt: string | null;
  resolvedAt: string | null;
}

export interface MessageDto {
  id: string;
  sessionId: string;
  externalMessageId?: string | null;
  role: MessageRole;
  content: string;
  deliveryStatus: DeliveryStatus;
  createdAt: string;
}

export interface SessionSummaryDto {
  id: string;
  taskId: string;
  taskKey: string;
  provider: string;
  externalSessionId: string | null;
  status: SessionStatus;
  workspacePath: string | null;
  branchName: string | null;
  processId: number | null;
  capabilities: AgentCapabilities | null;
  startedAt: string | null;
  endedAt: string | null;
  lastActivityAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface SessionDetailDto extends SessionSummaryDto {
  workspaceId: string | null;
  messages: MessageDto[];
  permissions: PermissionRecord[];
  pendingPermissions: PermissionRecord[];
}

export interface CreateSessionRequest {
  provider?: string;
  initialPrompt?: string;
}

export interface SendMessageRequest {
  content: string;
}

export interface ResolvePermissionRequest {
  requestId: string;
  decision: string;
  optionId?: string;
  note?: string;
}

export interface EventEnvelope {
  eventId: string;
  taskId: string | null;
  sessionId: string | null;
  eventType: EventType;
  occurredAt: string;
  sequence: number;
  payload: Record<string, unknown>;
}

export interface ChangedFile {
  path: string;
  oldPath: string | null;
  status: FileChangeStatus;
  untracked: boolean;
}

export interface GitDiffResult {
  filePath: string;
  status: FileChangeStatus;
  diff: string;
  binary: boolean;
}

export interface GitCommitInfo {
  hash: string;
  author: string;
  timestamp: string;
  message: string;
}

export interface GitStatusInfo {
  branchName: string;
  worktreePath: string;
  dirty: boolean;
  ahead: number;
  behind: number;
  recentCommits: GitCommitInfo[];
}

export interface RepositoryDto {
  id: string;
  name: string;
  cloneUrl: string | null;
  localPath: string | null;
  defaultBranch: string;
  credentialRef: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRepositoryRequest {
  name: string;
  cloneUrl?: string;
  localPath?: string;
  defaultBranch: string;
  credentialRef?: string;
}

export interface UpdateRepositoryRequest {
  name?: string;
  cloneUrl?: string;
  localPath?: string;
  defaultBranch?: string;
  credentialRef?: string;
}

export interface WorkspaceSettingsDto {
  id: string;
  defaultRepositoryId: string | null;
  defaultProvider: string;
  cliExecutable: string;
  cliArgs: string[];
  workspaceRoot: string;
  maxConcurrentSessions: number;
  autoStartOnInProgress: boolean;
  secretEnvNames: string[];
  updatedAt: string;
}

export interface UpdateWorkspaceSettingsRequest {
  defaultRepositoryId?: string | null;
  defaultProvider: string;
  cliExecutable: string;
  cliArgs?: string[];
  workspaceRoot: string;
  maxConcurrentSessions: number;
  autoStartOnInProgress: boolean;
  secretEnvValues?: Record<string, string>;
  removeSecretEnvNames?: string[];
}

export interface ApiErrorResponse {
  code: string;
  message: string;
  correlationId?: string;
  timestamp?: string;
  details?: Record<string, string>;
}

export type WsConnectionState = 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED';

export const TASK_STATUS_COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: 'BACKLOG', label: 'Backlog' },
  { status: 'TODO', label: 'Todo' },
  { status: 'IN_PROGRESS', label: 'In Progress' },
  { status: 'REVIEW', label: 'Review' },
  { status: 'DONE', label: 'Done' },
];
