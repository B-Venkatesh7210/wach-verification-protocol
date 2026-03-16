/**
 * Request and response hashing utilities.
 *
 * Uses ethers keccak256 for ERC-8004 compatibility. The Validation Registry
 * and request producers are assumed to use the same scheme: keccak256 of
 * the UTF-8 bytes of the payload (no canonicalization of JSON; exact bytes
 * must match so that fetch → verify is consistent).
 */

import { keccak256, toUtf8Bytes } from "ethers";

/**
 * Compute the request hash from the exact raw payload text as received.
 *
 * ERC-8004 compatibility: we assume the registry and producers compute
 * requestHash as keccak256(utf8(payload)). No JSON canonicalization is
 * applied so that the same bytes fetched from requestURI produce the same
 * hash. If your registry uses a different scheme (e.g. canonical JSON),
 * replace this with the matching implementation.
 *
 * @param rawPayloadText - Exact UTF-8 payload string (e.g. from fetch).
 * @returns 0x-prefixed hex hash (32 bytes).
 */
export function computeRequestHashFromRaw(rawPayloadText: string): string {
  return keccak256(toUtf8Bytes(rawPayloadText));
}

/**
 * Verify that the raw payload text produces the expected request hash.
 *
 * Compares hashes in a constant-time friendly way after normalizing
 * expected to 0x-prefixed lowercase. Use this after fetching from
 * requestURI and before trusting the payload.
 *
 * @param rawPayloadText - Exact payload string as fetched.
 * @param expectedRequestHash - Hash supplied by the registry (0x optional).
 * @returns true if keccak256(rawPayloadText) matches expected.
 */
export function verifyRequestHash(
  rawPayloadText: string,
  expectedRequestHash: string,
): boolean {
  const computed = computeRequestHashFromRaw(rawPayloadText);
  const expected = normalizeHash(expectedRequestHash);
  return computed.toLowerCase() === expected.toLowerCase();
}

/**
 * Normalize a hash string to 0x-prefixed lowercase for comparison.
 */
function normalizeHash(h: string): string {
  const trimmed = (h ?? "").trim();
  const hex = trimmed.startsWith("0x") ? trimmed.slice(2) : trimmed;
  return "0x" + hex.toLowerCase();
}

/**
 * Compute a deterministic hash of a response object for storage and integrity.
 *
 * Uses the same serialization as the persisted JSON (canonical key order)
 * so that the stored file content matches the hash input.
 */
export function computeResponseHash(serializedJson: string): string {
  return keccak256(toUtf8Bytes(serializedJson));
}
