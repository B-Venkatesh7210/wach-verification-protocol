/**
 * Response store abstraction and file-based implementation.
 *
 * Persists aggregated validation responses so they can be referenced by
 * responseURI and optionally retrieved by id. For MVP uses local files
 * under a responses/ directory; responseURI can be a path or file:// style
 * string for local-only use, or a public URL when baseUri is set accordingly.
 */

import { mkdir, readFile, writeFile } from "fs/promises";
import { join } from "path";
import type { AggregatedValidationResponse } from "../types/validation";
import { computeResponseHash } from "../utils/hash";
import { canonicalStringify } from "../utils/canonicalJson";
import { ResponseStorageError } from "../utils/errors";

/**
 * Result returned when persisting a response.
 */
export interface SaveResponseResult {
  /** Stable identifier (e.g. requestHash) used for retrieval. */
  id: string;
  /** URI at which the response can be obtained (public URL or file:// path for MVP). */
  uri: string;
  /** keccak256 of the persisted JSON; for integrity and ERC-8004 alignment. */
  responseHash: string;
}

/**
 * Interface that must be implemented by any response storage backend.
 */
export interface ResponseStore {
  /**
   * Persist a new aggregated validation response and return id, uri, and hash.
   */
  save(response: AggregatedValidationResponse): Promise<SaveResponseResult>;

  /**
   * Load a previously persisted response by id, or null if not found.
   */
  get(id: string): Promise<AggregatedValidationResponse | null>;
}

/**
 * Sanitize an id for use as a filename (allow hex, 0x, and safe chars).
 */
function safeFilename(id: string): string {
  const sanitized = id.replace(/[^0-9a-fA-Fx]/g, "_");
  return sanitized.length > 0 ? sanitized : "unknown";
}

/**
 * MVP file-based response store.
 *
 * Writes one JSON file per response under basePath, using requestHash as the
 * id so that the same validation request maps to the same file. responseURI
 * is built from baseUri + "/responses/" + id; for local-only MVP, baseUri
 * can be a file:// path or a path segment that callers interpret.
 */
export class FileResponseStore implements ResponseStore {
  private readonly basePath: string;
  private readonly baseUri: string;

  public constructor(basePath: string, baseUri: string) {
    this.basePath = basePath;
    this.baseUri = baseUri.replace(/\/$/, "");
  }

  /**
   * Persist response as JSON, compute hash from the same bytes, return uri and hash.
   */
  public async save(response: AggregatedValidationResponse): Promise<SaveResponseResult> {
    const id = response.requestHash;
    const filename = safeFilename(id) + ".json";

    const serialized = canonicalStringify(response);
    const responseHash = computeResponseHash(serialized);

    const dir = this.basePath;
    const filePath = join(dir, filename);

    try {
      await mkdir(dir, { recursive: true });
      await writeFile(filePath, serialized, "utf-8");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      throw new ResponseStorageError(`Failed to write response: ${message}`, {
        path: filePath,
        id,
        cause: String(e),
      });
    }

    const uri = `${this.baseUri}/responses/${id}`;
    return { id, uri, responseHash };
  }

  /**
   * Load a response by id (e.g. requestHash). Returns null if the file does not exist.
   */
  public async get(id: string): Promise<AggregatedValidationResponse | null> {
    const filename = safeFilename(id) + ".json";
    const filePath = join(this.basePath, filename);

    try {
      const raw = await readFile(filePath, "utf-8");
      const parsed = JSON.parse(raw) as AggregatedValidationResponse;
      return parsed;
    } catch (e: unknown) {
      const err = e as NodeJS.ErrnoException;
      if (err?.code === "ENOENT") {
        return null;
      }
      const message = err instanceof Error ? err.message : String(e);
      throw new ResponseStorageError(`Failed to read response: ${message}`, {
        path: filePath,
        id,
        cause: String(e),
      });
    }
  }
}
