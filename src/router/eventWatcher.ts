/**
 * Event watcher: watch the ERC-8004 Validation Registry for ValidationRequest
 * events and run the Router pipeline for each request targeted at this validator.
 *
 * Kept separate from processing logic: this module only subscribes to events,
 * filters by validator address, deduplicates by requestHash (in-memory MVP),
 * and delegates to router.validateRequest(). Clean start/stop and optional
 * handling of provider errors for resilience.
 *
 * Event assumptions (ERC-8004): ValidationRequest(address indexed validatorAddress,
 * uint256 indexed agentId, string requestURI, bytes32 indexed requestHash).
 * If your contract uses different argument order or names, adapt the listener
 * in contracts/ValidationRegistry.ts (listenForValidationRequests) and/or
 * the event payload parsing below.
 */

import type { Provider } from "ethers";
import { createValidationRegistryContract, listenForValidationRequests } from "../contracts";
import type { ValidationRequestEvent } from "../contracts";
import type { Router } from "./Router";

export interface EventWatcherOptions {
  /** EVM provider for the chain where the registry is deployed. */
  provider: Provider;
  /** Validation Registry contract address. */
  registryAddress: string;
  /** Only process events where validatorAddress equals this (router's validator). */
  validatorAddress: string;
  /** Router that runs the validation pipeline. */
  router: Router;
  /** Logger for lifecycle and per-request logs. */
  logger: { info: (msg: string) => void; error: (msg: string) => void; warn?: (msg: string) => void };
  /**
   * Called when the provider emits an error (e.g. RPC disconnect).
   * Use this to restart the watcher or exit the process.
   */
  onProviderError?: (err: Error) => void;
  /**
   * Max number of request hashes to remember for duplicate detection.
   * When exceeded, the cache is cleared (older requests may be processed again after restart).
   * Set to 0 to disable deduplication. Default 1000.
   */
  maxProcessedCache?: number;
}

const DEFAULT_MAX_PROCESSED_CACHE = 1000;

/**
 * In-memory set of request hashes we have already processed in this process.
 * Used to avoid duplicate processing when the same event is replayed or received twice.
 */
function formatRequestHash(h: string): string {
  const s = String(h).trim().toLowerCase();
  return s.startsWith("0x") ? s : "0x" + s;
}

/**
 * Validation request event watcher with start/stop and optional deduplication.
 */
export class ValidationRequestWatcher {
  private readonly options: EventWatcherOptions;
  private stopListener: (() => void) | null = null;
  private providerErrorListener: ((err: Error) => void) | null = null;
  private readonly processedRequestHashes = new Set<string>();
  private readonly maxProcessedCache: number;
  private running = false;

  public constructor(options: EventWatcherOptions) {
    this.options = options;
    this.maxProcessedCache = options.maxProcessedCache ?? DEFAULT_MAX_PROCESSED_CACHE;
  }

  /**
   * Start watching for ValidationRequest events. Idempotent: safe to call when already running.
   */
  public start(): void {
    if (this.running) {
      this.options.logger.info("[Watcher] Already running; no-op.");
      return;
    }

    const { provider, registryAddress, validatorAddress, router, logger, onProviderError } = this.options;
    const contract = createValidationRegistryContract(registryAddress, provider);

    // Subscribe to provider errors so the app can react to RPC issues (e.g. reconnect or exit).
    if (onProviderError && "on" in provider && typeof (provider as { on: (e: string, fn: (err: Error) => void) => void }).on === "function") {
      this.providerErrorListener = (err: Error) => {
        logger.error(`[Watcher] Provider error: ${err.message}`);
        onProviderError(err);
      };
      (provider as { on: (e: string, fn: (err: Error) => void) => void }).on("error", this.providerErrorListener);
    }

    this.stopListener = listenForValidationRequests(
      contract,
      async (event: ValidationRequestEvent) => {
        await this.handleEvent(event, router);
      },
      { filterValidatorAddress: validatorAddress },
    );

    this.running = true;
    logger.info("[Watcher] Started; listening for ValidationRequest events.");
    logger.info(`[Watcher] Validator address: ${validatorAddress}`);
    logger.info(`[Watcher] Registry: ${registryAddress}`);
  }

  /**
   * Stop watching and remove listeners. Idempotent.
   */
  public stop(): void {
    if (!this.running) return;

    if (this.stopListener) {
      this.stopListener();
      this.stopListener = null;
    }

    const { provider } = this.options;
    if (this.providerErrorListener && "off" in provider && typeof (provider as { off: (e: string, fn: (err: Error) => void) => void }).off === "function") {
      (provider as { off: (e: string, fn: (err: Error) => void) => void }).off("error", this.providerErrorListener);
      this.providerErrorListener = null;
    }

    this.running = false;
    this.options.logger.info("[Watcher] Stopped.");
  }

  /** Whether the watcher is currently subscribed. */
  public isRunning(): boolean {
    return this.running;
  }

  private async handleEvent(event: ValidationRequestEvent, router: Router): Promise<void> {
    const { logger } = this.options;
    const requestHashNorm = formatRequestHash(event.requestHash);
    const agentIdStr = event.agentId != null ? String(event.agentId) : "n/a";

    logger.info(
      `[Watcher] ValidationRequest received | requestHash=${requestHashNorm.slice(0, 18)}... agentId=${agentIdStr} validator=${event.validatorAddress.slice(0, 10)}... requestURI=${event.requestURI.slice(0, 60)}${event.requestURI.length > 60 ? "..." : ""}`,
    );

    if (this.maxProcessedCache > 0 && this.processedRequestHashes.has(requestHashNorm)) {
      logger.info(`[Watcher] Skipping duplicate requestHash=${requestHashNorm.slice(0, 18)}...`);
      return;
    }

    if (this.maxProcessedCache > 0) {
      this.processedRequestHashes.add(requestHashNorm);
      if (this.processedRequestHashes.size > this.maxProcessedCache) {
        this.processedRequestHashes.clear();
        if (logger.warn) logger.warn("[Watcher] Processed cache full; cleared (dedupe reset).");
      }
    }

    try {
      const response = await router.validateRequest({
        requestURI: event.requestURI,
        requestHash: event.requestHash,
        validatorAddress: event.validatorAddress,
      });
      logger.info(
        `[Watcher] Processed requestHash=${requestHashNorm.slice(0, 18)}... agentId=${agentIdStr} finalScore=${response.summary.finalScore} txHash=${response.txHash ?? "n/a"}`,
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      logger.error(`[Watcher] Failed requestHash=${requestHashNorm.slice(0, 18)}... agentId=${agentIdStr}: ${message}`);
    }
  }
}

/**
 * Start a one-off listener that processes events until the returned stop function is called.
 * For long-running services, prefer ValidationRequestWatcher (start/stop and error handling).
 */
export function startValidationRequestWatcher(options: EventWatcherOptions): () => void {
  const watcher = new ValidationRequestWatcher(options);
  watcher.start();
  return () => watcher.stop();
}
