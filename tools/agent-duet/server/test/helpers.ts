import { execFileSync } from 'node:child_process';
import type { OutgoingHttpHeaders } from 'node:http';

export function checkTmuxAvailable(): boolean {
  try {
    execFileSync('tmux', ['-V'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export interface WaitForOptions {
  label?: string;
  timeoutMs?: number;
  intervalMs?: number;
}

export async function waitFor(
  predicate: () => Promise<boolean> | boolean,
  options: string | WaitForOptions = {},
): Promise<void> {
  const opts: WaitForOptions =
    typeof options === 'string' ? { label: options } : options;
  const timeoutMs = opts.timeoutMs ?? 5000;
  const intervalMs = opts.intervalMs ?? 50;
  const label = opts.label;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(
    label
      ? `Condition "${label}" not met within ${timeoutMs}ms`
      : `Condition not met within ${timeoutMs}ms`,
  );
}

export function extractSessionCookie(headers: OutgoingHttpHeaders): string {
  const setCookie = headers['set-cookie'];
  const list = Array.isArray(setCookie)
    ? setCookie
    : typeof setCookie === 'string'
      ? [setCookie]
      : [];
  for (const raw of list) {
    const pair = raw.split(';')[0];
    if (pair && pair.startsWith('session=')) {
      return pair;
    }
  }
  throw new Error('Expected session Set-Cookie header');
}
