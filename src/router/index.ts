/**
 * Router module: validation pipeline, processor, event watcher, and factory.
 *
 * DevRel: The Router is the single entrypoint for the verification protocol.
 * It accepts (or watches for) validation requests targeted at its validator
 * address, fetches the request payload from requestURI, verifies requestHash,
 * runs the appropriate verifiers, aggregates scores, persists the response,
 * and submits validationResponse to the Validation Registry.
 */

import { JsonRpcProvider, Wallet } from "ethers";
import type { AppConfig } from "../config/env";
import { ValidationRegistryClient } from "../registry/ValidationRegistryClient";
import { FileResponseStore } from "../storage/ResponseStore";
import { MandateIntegrityVerifier } from "../verifiers/MandateIntegrityVerifier";
import { SwapReceiptVerifier } from "../verifiers/SwapReceiptVerifier";
import { defaultLogger } from "../utils/logging";
import { Router, type RouterOptions, type ValidateRequestParams } from "./Router";
import { startValidationRequestWatcher } from "./eventWatcher";

export type { RouterOptions, ValidateRequestParams };
export { Router } from "./Router";
export { processValidationRequest, type RequestProcessorDeps, type ProcessRequestParams } from "./requestProcessor";
export {
  ValidationRequestWatcher,
  startValidationRequestWatcher,
  type EventWatcherOptions,
} from "./eventWatcher";
export { getVerifiersForKind, getSupportedKinds, isSupportedPrimitiveKind, SUPPORTED_PRIMITIVE_KINDS } from "./verifierSelection";
export { parseValidationRequestPayload } from "./payloadParser";

/**
 * Build RouterOptions from AppConfig so the Router can be created with
 * the right registry client, verifiers, response store, and timeout.
 */
export function buildRouterOptions(config: AppConfig, logger = defaultLogger): RouterOptions {
  const provider = new JsonRpcProvider(config.rpc.defaultRpcUrl);
  const signer = new Wallet(config.wallet.privateKey, provider);

  const registryClient = new ValidationRegistryClient({
    provider,
    signer,
    address: config.registry.validationRegistryAddress,
  });

  const responseStore = new FileResponseStore(
    config.responseStorage.responseStoragePath,
    config.responseStorage.responseBaseUri,
  );

  const mandateIntegrityVerifier = new MandateIntegrityVerifier({
    deadlineGraceSeconds: config.scoring.mandateDeadlineGraceSeconds,
  });

  const getProvider = (chainId: number) => new JsonRpcProvider(config.rpc.getRpcUrl(chainId));
  const swapReceiptVerifier = new SwapReceiptVerifier({
    getProvider,
    amountToleranceBps: config.scoring.swapMinOutputToleranceBps,
  });

  const verifiers = [mandateIntegrityVerifier, swapReceiptVerifier];

  return {
    registryClient,
    verifiers,
    responseStore,
    requestTimeoutMs: config.server.requestTimeoutMs,
    logger,
  };
}

/**
 * Create a Router instance from config. Call logStartup() after creation
 * to log readiness and validator address.
 */
export function createRouter(options: RouterOptions): Router {
  return new Router(options);
}

/**
 * Create a Router from AppConfig and log startup. One-line setup for CLI or server.
 */
export function createRouterFromConfig(config: AppConfig, logger = defaultLogger): Router {
  const options = buildRouterOptions(config, logger);
  const router = createRouter(options);
  router.logStartup(config.wallet.validatorAddress);
  return router;
}
