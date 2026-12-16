export function parsePositiveInteger(
  value: string | number | null | undefined,
  fallback: number,
  maximum?: number,
): number;

export function createConnectionRateLimiter(options: {
  limit: number;
  windowMs: number;
}): (key: string, now?: number) => boolean;
