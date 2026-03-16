/**
 * Canonical JSON serialization for deterministic hashing.
 *
 * Sorts object keys recursively so that the same value always produces
 * the same string. Used when persisting and hashing response payloads.
 */

/**
 * Serialize a value to JSON with sorted object keys at every level.
 *
 * Pure function. Use the same output for writing to disk and for
 * computeResponseHash so that the stored file content matches the hash input.
 */
export function canonicalStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    sorted[key] = canonicalize(obj[key]);
  }
  return sorted;
}
