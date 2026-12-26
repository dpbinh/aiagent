export type SessionMode = 'default' | 'auto' | 'plan' | 'skip-permissions';
export type SessionView = 'open' | 'detached';
export type SessionStatus = SessionView | 'stopped';
export type WorkState = 'idle' | 'working' | 'waiting' | 'done' | 'error';

export interface SessionMeta {
  id: string;               // [a-z0-9]{10}
  name: string;             // tab label, 1..60 chars
  cwd: string;              // absolute, inside WORKSPACE_ROOT
  model?: string;
  mode: SessionMode;
  conversationId?: string;  // detected or resumed uuid
  view: SessionView;        // user preference
  order: number;
  createdAt: string;        // ISO
  lastStartedAt: string;    // ISO
}

export interface Session extends SessionMeta {
  status: SessionStatus;    // 'stopped' if tmux session missing, else view
  activityAt?: number;      // epoch ms of last output
  workState?: WorkState;
  workStateAt?: number;     // epoch ms of last workState transition
}

export type DirMode = 'existing' | 'new' | 'clone';
export interface CreateSessionRequest {
  name: string;
  dirMode: DirMode;
  path: string;             // relative to WORKSPACE_ROOT (target dir for new/clone)
  gitUrl?: string;          // required when dirMode = 'clone'
  model?: string;
  mode: SessionMode;
  conversationId?: string;
}

export interface UpdateSessionRequest {
  name?: string;
  view?: SessionView;
  order?: number;
}

export interface AgyModel {
  id: string;
  label: string;
}

export interface AgyConversation {
  id: string;
  size: string;
  modified: string;
  status: string;
  title: string;
}

export interface DirEntry {
  name: string;
  type: 'dir' | 'file' | 'symlink';
  size: number;
  mtime: string;
}

export interface DirListing {
  path: string;
  atRoot?: boolean;
  entries: DirEntry[];
}

// WS /ws/sessions/:id — text frames (binary frames carry raw terminal bytes)
export type TermClientMsg =
  | { type: 'resize'; cols: number; rows: number }
  | { type: 'ping' };

export type TermServerMsg =
  | { type: 'ready'; cols: number; rows: number } // tmux client attached at this size
  | { type: 'pong' }
  | { type: 'exit' }                      // tmux client detached / session ended
  | { type: 'error'; message: string };

// WS /ws/events — server → client JSON
export type EventMsg =
  | { type: 'sessions'; sessions: Session[]; maxSessions?: number }
  | { type: 'activity'; sessionId: string; at: number }
  | { type: 'status'; sessionId: string; workState: WorkState; at: number };

export interface ApiError {
  error: string;
  message: string;
  retryAfter?: number;
  conflicts?: string[];
}
