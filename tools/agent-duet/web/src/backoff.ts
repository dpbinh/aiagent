const MIN_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10_000;

export function nextBackoffMs(attempt: number): number {
  return Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** attempt);
}
