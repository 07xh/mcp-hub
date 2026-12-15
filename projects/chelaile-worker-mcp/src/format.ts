// Shared geometry normalization helpers used by the read-only bus adapters.
// MCP response formatting and schemas live in the Worker SDK v2 entrypoint.

export function sanitizeDistance(d?: number): number | undefined {
  if (d == null || d < 0 || d > 5_000_000) return undefined;
  return d;
}

export function roundCoord(n: number | undefined): number {
  if (n == null || !Number.isFinite(n)) return 0;
  return Math.round(n * 1_000_000) / 1_000_000;
}
