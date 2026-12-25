import os from 'node:os';
import type { AgyConversation, AgyModel, SessionMode } from '@agy-web/shared';
import { childEnv } from './child-env.js';
import type { AppConfig } from './config.js';
import { run } from './exec.js';

export type AgyConfig = Pick<AppConfig, 'agyBin'>;

const ANSI_RE = /\x1b\[[0-9;]*m/g;
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONVERSATION_HEADER_RE = /^ID\s+SIZE\s+MODIFIED\s+STATUS\s+TITLE/;
const CONVERSATION_ROW_RE =
  /^([0-9a-f-]{36})\s+(\S+\s+\S+)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+(\S+)\s+(.*)$/;

const AGY_TIMEOUT_MS = 30_000;
const MODELS_CACHE_TTL_MS = 10 * 60 * 1000;

export const DEFAULT_DETECT_INTERVALS: readonly number[] = [
  2000, 3000, 5000, 5000,
  10000, 10000, 10000, 10000, 10000,
  10000, 10000, 10000, 10000, 10000,
  5000,
];

function stripAnsi(input: string): string {
  return input.replace(ANSI_RE, '');
}

function buildAgyEnv(): NodeJS.ProcessEnv {
  return childEnv({
    HOME: process.env.HOME ?? os.homedir(),
    PATH: process.env.PATH ?? '',
  });
}

export function parseModels(stdout: string): AgyModel[] {
  const clean = stripAnsi(stdout);
  const models: AgyModel[] = [];

  for (const rawLine of clean.split(/\r?\n/)) {
    if (!rawLine.includes('\t')) continue;
    const trimmedLine = rawLine.trim();
    if (!trimmedLine || trimmedLine === 'Fetching available models...') continue;

    const tabIdx = rawLine.indexOf('\t');
    const id = rawLine.slice(0, tabIdx).trim();
    const label = rawLine.slice(tabIdx + 1).trim();
    if (!id || !label) continue;

    models.push({ id, label });
  }

  return models;
}

export function parseConversations(stdout: string): AgyConversation[] {
  const clean = stripAnsi(stdout);
  const lines = clean.split(/\r?\n/);

  const headerIdx = lines.findIndex((line) => CONVERSATION_HEADER_RE.test(line.trim()));
  if (headerIdx === -1) {
    console.warn('[agy] Missing header in conversations list output');
    return [];
  }

  const conversations: AgyConversation[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i]?.trim();
    if (!line) continue;

    const match = CONVERSATION_ROW_RE.exec(line);
    if (!match) continue;

    const id = match[1]!;
    const size = match[2]!;
    const modified = match[3]!;
    const status = match[4]!;
    const title = match[5]!.trim();

    conversations.push({ id, size, modified, status, title });
  }

  return conversations;
}

export interface BuildAgyArgsOptions {
  model?: string;
  mode: SessionMode;
  conversationId?: string;
}

export function buildAgyArgs(opts: BuildAgyArgsOptions): string[] {
  const args: string[] = [];

  if (opts.model !== undefined) {
    if (!MODEL_ID_RE.test(opts.model)) {
      throw new Error(`Invalid model id: "${opts.model}"`);
    }
    args.push('--model', opts.model);
  }

  switch (opts.mode) {
    case 'default':
      break;
    case 'auto':
      args.push('--mode', 'auto');
      break;
    case 'plan':
      args.push('--mode', 'plan');
      break;
    case 'skip-permissions':
      args.push('--dangerously-skip-permissions');
      break;
    default: {
      const exhaustive: never = opts.mode;
      throw new Error(`Invalid session mode: ${String(exhaustive)}`);
    }
  }

  if (opts.conversationId !== undefined) {
    if (!UUID_RE.test(opts.conversationId)) {
      throw new Error(`Invalid conversation id: "${opts.conversationId}"`);
    }
    args.push('-r', opts.conversationId);
  }

  return args;
}

/**
 * Wraps `agy` args inside a login bash shell that falls back to interactive bash on exit.
 * `AGY_BIN` is read from the session environment so the script string stays constant.
 */
export function buildLaunchCommand(args: string[]): string[] {
  return ['bash', '-lc', '"${AGY_BIN:-agy}" "$@"; exec bash', 'agy-web', ...args];
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(!signal?.aborted);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface DetectionCoordinator {
  begin(): () => void;
  enqueueClaim<T>(fn: () => Promise<T>): Promise<T>;
  readonly claimedIds: Set<string>;
}

/**
 * Coordinates concurrent conversation detections for a single AgyClient instance.
 * Only the short list+diff+claim step is serialized so polls sleep concurrently.
 */
export function createDetectionCoordinator(): DetectionCoordinator {
  let chain: Promise<void> = Promise.resolve();
  let activeDetections = 0;
  const claimedIds = new Set<string>();

  return {
    begin(): () => void {
      activeDetections++;
      let ended = false;
      return () => {
        if (ended) return;
        ended = true;
        activeDetections--;
        if (activeDetections === 0) {
          claimedIds.clear();
        }
      };
    },
    enqueueClaim<T>(fn: () => Promise<T>): Promise<T> {
      const next = chain.then(fn, fn);
      chain = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
    claimedIds,
  };
}

export interface DetectConversationOptions {
  intervals?: readonly number[];
  signal?: AbortSignal;
  listConversations?: () => Promise<AgyConversation[]>;
  coordinator?: DetectionCoordinator;
}

export async function detectNewConversationWith(
  before: Set<string>,
  listConversations: () => Promise<AgyConversation[]>,
  options: Omit<DetectConversationOptions, 'listConversations'> = {},
): Promise<string | undefined> {
  const intervals = options.intervals ?? DEFAULT_DETECT_INTERVALS;
  const { signal } = options;
  const coordinator = options.coordinator ?? createDetectionCoordinator();

  if (signal?.aborted) {
    return undefined;
  }

  const endDetection = coordinator.begin();
  try {
    for (const waitMs of intervals) {
      const ok = await sleepAbortable(waitMs, signal);
      if (!ok || signal?.aborted) {
        return undefined;
      }

      const outcome = await coordinator.enqueueClaim(async () => {
        if (signal?.aborted) {
          return { done: true as const, id: undefined };
        }

        const conversations = await listConversations();
        if (signal?.aborted) {
          return { done: true as const, id: undefined };
        }

        const newIds: string[] = [];
        for (const conv of conversations) {
          if (!before.has(conv.id) && !coordinator.claimedIds.has(conv.id)) {
            newIds.push(conv.id);
          }
        }

        if (newIds.length === 1) {
          const foundId = newIds[0]!;
          coordinator.claimedIds.add(foundId);
          return { done: true as const, id: foundId };
        }

        if (newIds.length > 1) {
          return { done: true as const, id: undefined };
        }

        return { done: false as const };
      });

      if (outcome.done) {
        return outcome.id;
      }
    }

    return undefined;
  } finally {
    endDetection();
  }
}

export interface AgyClient {
  listModels(): Promise<AgyModel[]>;
  listConversations(): Promise<AgyConversation[]>;
  snapshotConversationIds(): Promise<Set<string>>;
  detectNewConversation(
    before: Set<string>,
    options?: DetectConversationOptions,
  ): Promise<string | undefined>;
  clearModelsCache(): void;
}

export function createAgyClient(cfg: AgyConfig): AgyClient {
  let cachedModels: { expiresAt: number; models: AgyModel[] } | undefined;
  const coordinator = createDetectionCoordinator();

  async function listModels(): Promise<AgyModel[]> {
    const now = Date.now();
    if (cachedModels && now < cachedModels.expiresAt) {
      return cachedModels.models.map((m) => ({ ...m }));
    }

    const { stdout } = await run(cfg.agyBin, ['models'], {
      env: buildAgyEnv(),
      timeoutMs: AGY_TIMEOUT_MS,
    });
    const models = parseModels(stdout);
    if (models.length > 0) {
      cachedModels = {
        expiresAt: now + MODELS_CACHE_TTL_MS,
        models,
      };
    }
    return models.map((m) => ({ ...m }));
  }

  async function listConversations(): Promise<AgyConversation[]> {
    const { stdout } = await run(cfg.agyBin, ['conversations', 'list'], {
      env: buildAgyEnv(),
      timeoutMs: AGY_TIMEOUT_MS,
    });
    const conversations = parseConversations(stdout);
    conversations.sort((a, b) => b.modified.localeCompare(a.modified));
    return conversations;
  }

  async function snapshotConversationIds(): Promise<Set<string>> {
    const conversations = await listConversations();
    return new Set(conversations.map((c) => c.id));
  }

  async function detectNewConversation(
    before: Set<string>,
    options: DetectConversationOptions = {},
  ): Promise<string | undefined> {
    const lister = options.listConversations ?? listConversations;
    return detectNewConversationWith(before, lister, {
      coordinator,
      ...options,
    });
  }

  function clearModelsCache(): void {
    cachedModels = undefined;
  }

  return {
    listModels,
    listConversations,
    snapshotConversationIds,
    detectNewConversation,
    clearModelsCache,
  };
}
