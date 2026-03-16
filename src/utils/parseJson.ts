/**
 * Safe JSON parsing helpers.
 *
 * Pure functions for parsing request/response payloads with clear error
 * reporting instead of throwing on malformed input.
 */

export type ParseJsonResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

/**
 * Parse a JSON string safely.
 *
 * Pure function: no I/O, no side effects. Returns a discriminated union
 * so callers can handle success and failure without try/catch.
 *
 * @param raw - Raw string (e.g. response body from fetch).
 * @returns Either { success: true, data } or { success: false, error }.
 */
export function parseJsonSafe<T = unknown>(raw: string): ParseJsonResult<T> {
  if (typeof raw !== "string") {
    return { success: false, error: "Expected string input" };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { success: false, error: "Empty payload" };
  }
  try {
    const data = JSON.parse(trimmed) as T;
    return { success: true, data };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { success: false, error: `Invalid JSON: ${message}` };
  }
}
