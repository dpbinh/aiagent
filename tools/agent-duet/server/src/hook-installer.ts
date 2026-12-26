import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export const HOOK_KEY = 'agent-duet-status';

interface HookCommandHandler {
  type: 'command';
  command: string;
  timeout: number;
}

interface HookMatcherGroup {
  matcher: string;
  hooks: HookCommandHandler[];
}

interface HookEntry {
  SessionStart: HookCommandHandler[];
  PreInvocation: HookCommandHandler[];
  PostInvocation: HookCommandHandler[];
  PreToolUse: HookMatcherGroup[];
  PostToolUse: HookMatcherGroup[];
  Stop: HookCommandHandler[];
}

export interface EnsureHooksOptions {
  dataDir: string;
  hooksJsonPath: string;
  nodeBin?: string;
}

export interface EnsureHooksResult {
  installed: boolean;
  scriptPath: string;
}

function shellQuote(arg: string): string {
  return `"${arg.replace(/(["\\$`])/g, '\\$1')}"`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function buildHookEntry(command: string): HookEntry {
  const handler: HookCommandHandler = {
    type: 'command',
    command,
    timeout: 5,
  };
  const grouped: HookMatcherGroup[] = [{ matcher: '*', hooks: [handler] }];

  return {
    SessionStart: [handler],
    PreInvocation: [handler],
    PostInvocation: [handler],
    PreToolUse: grouped,
    PostToolUse: grouped,
    Stop: [handler],
  };
}

async function atomicWriteFile(
  filePath: string,
  content: string,
  mode?: number,
): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tmpPath, content, { encoding: 'utf8', mode });
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

export function buildHookScriptSource(): string {
  return `import fs from 'node:fs';
import path from 'node:path';

const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

function finish() {
  process.stdout.write('{}\\n');
  process.exit(0);
}

const sessionId = process.env.AGY_WEB_SESSION_ID;
const hookDir = process.env.AGY_WEB_HOOK_DIR;

if (!sessionId || !hookDir || !SESSION_ID_RE.test(sessionId)) {
  finish();
}

let raw = '';
try {
  raw = fs.readFileSync(0, 'utf8');
} catch {
  finish();
}

let payload;
try {
  payload = JSON.parse(raw);
} catch {
  finish();
}

if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
  finish();
}

const record = {
  event: payload.hookEventName,
  at: Date.now(),
  ...(payload.toolCall?.name !== undefined ? { toolName: payload.toolCall.name } : {}),
  ...(payload.toolCall?.id !== undefined ? { toolCallId: payload.toolCall.id } : {}),
  ...(payload.terminationReason !== undefined
    ? { terminationReason: payload.terminationReason }
    : {}),
  ...(payload.fullyIdle !== undefined ? { fullyIdle: payload.fullyIdle } : {}),
};

const targetPath = path.join(hookDir, \`\${sessionId}.json\`);
const tmpPath = path.join(hookDir, \`\${sessionId}.\${process.pid}.tmp\`);

try {
  fs.mkdirSync(hookDir, { recursive: true });
  fs.writeFileSync(tmpPath, JSON.stringify(record), 'utf8');
  fs.renameSync(tmpPath, targetPath);
} catch {
  try {
    fs.rmSync(tmpPath, { force: true });
  } catch {
    // ignore cleanup error
  }
}

finish();
`;
}

export async function ensureHooksInstalled(
  opts: EnsureHooksOptions,
): Promise<EnsureHooksResult> {
  const scriptPath = path.join(opts.dataDir, 'bin', 'status-hook.mjs');
  const scriptSource = buildHookScriptSource();
  await atomicWriteFile(scriptPath, scriptSource, 0o755);

  const nodeBin = opts.nodeBin ?? process.execPath;
  const command = `${shellQuote(nodeBin)} ${shellQuote(scriptPath)}`;
  const entry = buildHookEntry(command);

  let existed = false;
  let parsed: Record<string, unknown> = {};

  try {
    const raw = await fs.readFile(opts.hooksJsonPath, 'utf8');
    existed = true;
    const loaded: unknown = JSON.parse(raw);
    if (!isPlainObject(loaded)) {
      console.warn(
        `[hooks] ${opts.hooksJsonPath} does not contain a JSON object; skipping hook install`,
      );
      return { installed: false, scriptPath };
    }
    parsed = loaded;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code !== 'ENOENT') {
      console.warn(
        `[hooks] Failed to parse ${opts.hooksJsonPath}; skipping hook install:`,
        err instanceof Error ? err.message : String(err),
      );
      return { installed: false, scriptPath };
    }
  }

  if (isDeepStrictEqual(parsed[HOOK_KEY], entry)) {
    return { installed: true, scriptPath };
  }

  if (existed) {
    const backupPath = `${opts.hooksJsonPath}.bak`;
    try {
      await fs.copyFile(opts.hooksJsonPath, backupPath, fs.constants.COPYFILE_EXCL);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code !== 'EEXIST') {
        throw err;
      }
    }
  }

  const next = { ...parsed, [HOOK_KEY]: entry };
  await atomicWriteFile(opts.hooksJsonPath, `${JSON.stringify(next, null, 2)}\n`);

  return { installed: true, scriptPath };
}
