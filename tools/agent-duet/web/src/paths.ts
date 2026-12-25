export function normalizeRelPath(rel: string): string {
  const trimmed = rel.trim().replace(/^\/+|\/+$/g, '');
  return trimmed === '.' ? '' : trimmed;
}

export function joinRelPath(base: string, segment: string): string {
  const cleanBase = normalizeRelPath(base);
  const parts = cleanBase ? cleanBase.split('/').filter(Boolean) : [];
  const cleanSeg = segment.trim().replace(/^\/+|\/+$/g, '');

  if (cleanSeg === '..') {
    if (parts.length > 0 && parts[parts.length - 1] !== '..') {
      parts.pop();
    } else {
      parts.push('..');
    }
  } else if (cleanSeg && cleanSeg !== '.') {
    parts.push(...cleanSeg.split('/').filter(Boolean));
  }

  return parts.join('/');
}

export function joinSessionPath(base: string, segment: string): string {
  return joinRelPath(base, segment) || '.';
}

export function basenameRelPath(rel: string, fallback = 'workspace'): string {
  const norm = normalizeRelPath(rel);
  if (!norm) return fallback;
  const parts = norm.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? fallback;
}
