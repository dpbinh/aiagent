import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

export type TrustProxyConfig = boolean | number;

export interface AppConfig {
  readonly nodeEnv: string;
  readonly port: number;
  readonly host: string;
  readonly logLevel: string;
  readonly webDist: string;
  readonly workspaceRoot: string;
  readonly dataDir: string;
  readonly hookEventsDir: string;
  readonly hooksJsonPath: string;
  readonly disableHookInstall: boolean;
  readonly maxSessions: number;
  readonly uploadMaxMb: number;
  readonly agyBin: string;
  readonly tmuxConf: string;
  readonly tmuxSocket: string;
  readonly passwordHash: string;
  readonly sessionSecret: string;
  readonly cookieSecure: boolean;
  readonly trustProxy: TrustProxyConfig;
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${name}: expected a positive integer, got "${raw}"`);
  }
  return parsed;
}

function parseBoolean(raw: string | undefined, fallback: boolean, name: string): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new Error(`Invalid ${name}: expected boolean ("true" or "false"), got "${raw}"`);
}

function parseTrustProxy(raw: string | undefined): TrustProxyConfig {
  if (raw === undefined || raw.trim() === '') return false;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'false' || normalized === '0') return false;
  if (normalized === 'true') return 1;
  if (/^\d+$/.test(normalized)) {
    const hops = Number(normalized);
    if (Number.isSafeInteger(hops) && hops > 0) return hops;
  }
  throw new Error(
    `Invalid TRUST_PROXY: expected "false", "true", or a positive integer hop count, got "${raw}"`,
  );
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV?.trim() || 'development';
  const isProduction = nodeEnv === 'production';

  const port = parsePositiveInt(env.PORT, 3000, 'PORT');
  const host = env.HOST?.trim() || '0.0.0.0';
  const logLevel = env.LOG_LEVEL?.trim() || 'info';
  const webDist = env.WEB_DIST?.trim()
    ? path.resolve(env.WEB_DIST.trim())
    : path.resolve(REPO_ROOT, 'web/dist');
  const workspaceRoot = env.WORKSPACE_ROOT?.trim()
    ? path.resolve(env.WORKSPACE_ROOT.trim())
    : isProduction
      ? '/workspace'
      : path.resolve(REPO_ROOT, '.data/workspace');
  const dataDir = path.resolve(
    env.DATA_DIR?.trim() || path.join(os.homedir(), '.agy-web'),
  );
  const hookEventsDir = path.join(dataDir, 'hook-events');
  const hooksJsonPath = env.AGY_HOOKS_JSON?.trim()
    ? path.resolve(env.AGY_HOOKS_JSON.trim())
    : path.join(os.homedir(), '.gemini', 'config', 'hooks.json');
  const disableHookInstall = env.AGY_DISABLE_HOOK_INSTALL === '1';
  const maxSessions = parsePositiveInt(env.MAX_SESSIONS, 10, 'MAX_SESSIONS');
  const uploadMaxMb = parsePositiveInt(env.UPLOAD_MAX_MB, 512, 'UPLOAD_MAX_MB');
  const agyBin = env.AGY_BIN?.trim() || 'agy';
  const tmuxConf = env.TMUX_CONF?.trim()
    ? path.resolve(env.TMUX_CONF.trim())
    : isProduction
      ? '/etc/tmux.conf'
      : path.resolve(REPO_ROOT, 'docker/tmux.conf');
  const tmuxSocket = env.TMUX_SOCKET?.trim() || 'agyweb';

  let passwordHash = env.APP_PASSWORD_HASH?.trim() || '';
  if (!passwordHash) {
    if (isProduction) {
      throw new Error('APP_PASSWORD_HASH is required when NODE_ENV=production');
    }
    console.warn('[config] WARNING: APP_PASSWORD_HASH is not set; using development password "dev"');
    passwordHash = bcrypt.hashSync('dev', 8);
  }

  let sessionSecret = env.SESSION_SECRET?.trim() || '';
  if (sessionSecret) {
    if (!/^[0-9a-fA-F]{64,}$/.test(sessionSecret) || sessionSecret.length % 2 !== 0) {
      throw new Error(
        'Invalid SESSION_SECRET: must be an even-length hex string of at least 64 characters (32 bytes)',
      );
    }
  } else {
    if (isProduction) {
      throw new Error(
        'SESSION_SECRET is required when NODE_ENV=production (hex string of at least 64 chars)',
      );
    }
    console.warn('[config] WARNING: SESSION_SECRET is not set; generating ephemeral secret for development');
    sessionSecret = crypto.randomBytes(32).toString('hex');
  }

  const cookieSecure = parseBoolean(
    env.COOKIE_SECURE,
    nodeEnv !== 'development',
    'COOKIE_SECURE',
  );
  const trustProxy = parseTrustProxy(env.TRUST_PROXY);

  return Object.freeze({
    nodeEnv,
    port,
    host,
    logLevel,
    webDist,
    workspaceRoot,
    dataDir,
    hookEventsDir,
    hooksJsonPath,
    disableHookInstall,
    maxSessions,
    uploadMaxMb,
    agyBin,
    tmuxConf,
    tmuxSocket,
    passwordHash,
    sessionSecret,
    cookieSecure,
    trustProxy,
  });
}

export async function ensureDirs(
  config: Pick<AppConfig, 'workspaceRoot' | 'dataDir' | 'hookEventsDir'>,
): Promise<void> {
  await Promise.all([
    fs.mkdir(config.workspaceRoot, { recursive: true }),
    fs.mkdir(config.dataDir, { recursive: true }),
    fs.mkdir(config.hookEventsDir, { recursive: true }),
  ]);
}
