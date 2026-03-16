/**
 * Core validation router service.
 *
 * Entrypoint for the validation protocol: consume a validation request (e.g. from
 * CLI or from a ValidationRequest event), run the request processor pipeline,
 * and optionally listen for on-chain events. Orchestration is delegated to
 * the request processor; the Router holds dependencies and exposes validateRequest
 * and startup logging.
 */

import type { AggregatedValidationResponse } from "../types/validation";
import type { Verifier } from "../verifiers/base";
import type { ValidationRegistryClient } from "../registry/ValidationRegistryClient";
import type { ResponseStore } from "../storage/ResponseStore";
import { processValidationRequest } from "./requestProcessor";
import { getSupportedKinds } from "./verifierSelection";

/**
 * Dependencies required to construct a Router instance.
 */
export interface RouterOptions {
  registryClient: ValidationRegistryClient;
  verifiers: Verifier[];
  responseStore: ResponseStore;
  /** Timeout in ms for fetching request payload from requestURI. */
  requestTimeoutMs?: number;
  logger?: { info: (msg: string) => void; error: (msg: string) => void; warn?: (msg: string) => void };
}

/**
 * Parameters required to validate a single request.
 */
export interface ValidateRequestParams {
  requestURI: string;
  requestHash: string;
  validatorAddress: string;
}

/**
 * Router service: runs the validation pipeline for each request.
 */
export class Router {
  private readonly registryClient: ValidationRegistryClient;
  private readonly verifiers: Verifier[];
  private readonly responseStore: ResponseStore;
  private readonly requestTimeoutMs: number;
  private readonly logger: NonNullable<RouterOptions["logger"]>;

  public constructor(options: RouterOptions) {
    this.registryClient = options.registryClient;
    this.verifiers = options.verifiers;
    this.responseStore = options.responseStore;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
    this.logger = options.logger ?? console;
  }

  /**
   * Process one validation request end-to-end: fetch → verify hash → parse →
   * select verifiers → run verifiers → aggregate → persist → submit.
   *
   * Call this when you have a requestURI, requestHash, and the validator address
   * (e.g. from the CLI or from a ValidationRequest event).
   */
  public async validateRequest(params: ValidateRequestParams): Promise<AggregatedValidationResponse> {
    return processValidationRequest(params, {
      verifiers: this.verifiers,
      responseStore: this.responseStore,
      registryClient: this.registryClient,
      requestTimeoutMs: this.requestTimeoutMs,
      logger: this.logger,
    });
  }

  /**
   * Log router readiness and configuration (supported kinds, timeout).
   * Call once at startup so operators see a clear startup message.
   */
  public logStartup(validatorAddress?: string): void {
    const kinds = getSupportedKinds(this.verifiers);
    this.logger.info("[Router] Validation router ready.");
    this.logger.info(`[Router] Verifiers: ${this.verifiers.map((v) => v.name).join(", ")}`);
    this.logger.info(`[Router] Supported mandate kinds: ${kinds.size > 0 ? [...kinds].join(", ") : "none"}`);
    this.logger.info(`[Router] Request timeout: ${this.requestTimeoutMs}ms`);
    if (validatorAddress) {
      this.logger.info(`[Router] Validator address: ${validatorAddress}`);
    }
  }
}

