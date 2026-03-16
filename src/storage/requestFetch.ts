/**
 * Request payload fetch from requestURI.
 *
 * Fetches the raw body from the validation request URI (HTTP/HTTPS, IPFS, or file).
 * Used before parsing and hash verification. ERC-8004: the registry stores
 * a requestURI that points to the JSON payload; we fetch it and verify
 * requestHash against the exact bytes.
 */

import { readFile } from "fs/promises";
import { fileURLToPath } from "url";
import type { Logger } from "../utils/logging";
import { RequestFetchError } from "../utils/errors";

export interface FetchRequestPayloadOptions {
  /** Timeout in milliseconds. */
  timeoutMs: number;
  /** Optional logger; failures are logged before throwing. */
  logger?: Logger;
}

/**
 * Fetch raw request payload text from requestURI.
 *
 * Supports:
 * - http: and https: — uses global fetch with timeout.
 * - ipfs: — resolved via a public HTTP gateway (MVP).
 * - file: — reads from the local path (MVP; useful for local dev).
 *
 * On failure logs (if logger provided) and throws RequestFetchError with
 * context (uri, status, cause). Pure in the sense that the same URI and
 * network state yield the same result; I/O is the only side effect.
 */
export async function fetchRequestPayloadRaw(
  requestURI: string,
  options: FetchRequestPayloadOptions,
): Promise<string> {
  const { timeoutMs, logger } = options;

  if (requestURI.startsWith("ipfs://")) {
    const cid = requestURI.slice("ipfs://".length);
    const gatewayUrl = `https://ipfs.io/ipfs/${cid}`;
    return fetchHttpUri(gatewayUrl, timeoutMs, logger);
  }

  if (requestURI.startsWith("file://")) {
    return fetchFileUri(requestURI, logger);
  }

  if (
    requestURI.startsWith("http://") ||
    requestURI.startsWith("https://")
  ) {
    return fetchHttpUri(requestURI, timeoutMs, logger);
  }

  const message = `Unsupported requestURI scheme; use http(s): or file:. Got: ${requestURI.slice(0, 50)}...`;
  logger?.error(message);
  throw new RequestFetchError(message, { requestURI: requestURI.slice(0, 200) });
}

/**
 * Read body from a file: URI (local path).
 */
async function fetchFileUri(uri: string, logger?: Logger): Promise<string> {
  let path: string;
  try {
    path = fileURLToPath(uri);
  } catch (e) {
    const message = `Invalid file URI: ${e instanceof Error ? e.message : String(e)}`;
    logger?.error(message);
    throw new RequestFetchError(message, { requestURI: uri });
  }

  try {
    const body = await readFile(path, "utf-8");
    return body;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    logger?.error(`Failed to read file from requestURI: ${message}`);
    throw new RequestFetchError(`Failed to read file: ${message}`, {
      requestURI: uri,
      path,
      cause: String(e),
    });
  }
}

/**
 * Fetch body from an HTTP or HTTPS URI with timeout.
 */
async function fetchHttpUri(
  uri: string,
  timeoutMs: number,
  logger?: Logger,
): Promise<string> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(uri, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const message = `Request failed with status ${response.status} ${response.statusText}`;
      logger?.error(`${message}: ${uri}`);
      throw new RequestFetchError(message, {
        requestURI: uri,
        status: response.status,
        statusText: response.statusText,
      });
    }

    const text = await response.text();
    return text;
  } catch (e) {
    clearTimeout(timeoutId);

    if (e instanceof RequestFetchError) {
      throw e;
    }

    const message = e instanceof Error ? e.message : String(e);
    const isAbort = e instanceof Error && e.name === "AbortError";
    const logMessage = isAbort
      ? `Request timeout after ${timeoutMs}ms: ${uri}`
      : `Request failed: ${message}: ${uri}`;
    logger?.error(logMessage);

    throw new RequestFetchError(
      isAbort ? `Timeout after ${timeoutMs}ms` : message,
      {
        requestURI: uri,
        timeoutMs,
        cause: String(e),
      },
    );
  }
}
