export function parsePositiveInteger(
  value: string | number | null | undefined,
  fallback: number,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) return fallback;
  return parsed;
}

export function createConnectionRateLimiter(options: {
  limit: number;
  windowMs: number;
}): (key: string, now?: number) => boolean {
  const { limit, windowMs } = options;
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError('limit must be a positive integer');
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new TypeError('windowMs must be a positive integer');
  }

  const entries = new Map<string, { startedAt: number; count: number }>();

  return function allowConnection(key: string, now = Date.now()): boolean {
    const current = entries.get(key);

    if (!current || now - current.startedAt >= windowMs || now < current.startedAt) {
      entries.set(key, { startedAt: now, count: 1 });
      return true;
    }

    if (current.count >= limit) return false;

    current.count += 1;

    if (entries.size > 4096) {
      for (const [entryKey, entry] of entries) {
        if (now - entry.startedAt >= windowMs) entries.delete(entryKey);
      }
    }

    return true;
  };
}
