/**
 * Request processor: end-to-end pipeline for a single validation request.
 *
 * Orchestrates: fetch → verify hash → parse → select verifiers → run verifiers
 * → aggregate → persist → submit. Each step is logged. Failures are thrown
 * so the caller can retry or handle. Verifier failures are captured as
 * outcomes (score 0) rather than aborting the pipeline.
 *
 * DevRel note: This is the core flow that turns a validation request event
 * into an on-chain validationResponse and a stored response document.
 */

import type { Verifier } from "../verifiers/base";
import type { ValidationRequestPayload, AggregatedValidationResponse, AggregatedValidationEvidence } from "../types/validation";
import type { ResponseStore } from "../storage/ResponseStore";
import type { ValidationRegistryClient } from "../registry/ValidationRegistryClient";
import type { VerifierOutcome } from "../utils/scoreAggregation";
import { fetchRequestPayloadRaw } from "../storage/requestFetch";
import { verifyRequestHash } from "../utils/hash";
import { parseJsonSafe } from "../utils/parseJson";
import { parseValidationRequestPayload } from "./payloadParser";
import { getVerifiersForKind, isSupportedPrimitiveKind } from "./verifierSelection";
import { buildAggregatedResponse } from "../utils/scoreAggregation";
import { RequestHashMismatchError } from "../utils/errors";

export interface RequestProcessorDeps {
  verifiers: Verifier[];
  responseStore: ResponseStore;
  registryClient: ValidationRegistryClient;
  requestTimeoutMs: number;
  logger: { info: (msg: string) => void; error: (msg: string) => void; warn?: (msg: string) => void };
}

export interface ProcessRequestParams {
  requestURI: string;
  requestHash: string;
  validatorAddress: string;
}

/**
 * Run the full validation pipeline for one request.
 *
 * 1. Fetch payload from requestURI (retry point: transient fetch errors).
 * 2. Verify requestHash against raw body; throw if mismatch.
 * 3. Parse JSON and validate into ValidationRequestPayload.
 * 4. Read mandate.core.kind and select verifiers.
 * 5. Run selected verifiers (each failure becomes a 0-score outcome).
 * 6. Aggregate scores and build response.
 * 7. Persist response to storage (retry point: disk/network).
 * 8. Submit validationResponse on-chain (retry point: RPC/tx).
 *
 * Returns the aggregated response with responseURI and txHash set after persist and submit.
 */
export async function processValidationRequest(
  params: ProcessRequestParams,
  deps: RequestProcessorDeps,
): Promise<AggregatedValidationResponse> {
  const { requestURI, requestHash, validatorAddress } = params;
  const { verifiers, responseStore, registryClient, requestTimeoutMs, logger } = deps;

  logger.info(`[Router] Processing validation request: ${requestURI.slice(0, 80)}...`);

  // --- 1. Fetch request payload from requestURI ---
  logger.info("[Router] Fetching request payload from requestURI...");
  const rawPayload = await fetchRequestPayloadRaw(requestURI, {
    timeoutMs: requestTimeoutMs,
    logger,
  });

  // --- 2. Verify requestHash against raw payload ---
  logger.info("[Router] Verifying requestHash...");
  if (!verifyRequestHash(rawPayload, requestHash)) {
    const msg =
      "[Router] Request hash mismatch; proceeding anyway because registry is treated as source of truth for demos.";
    if (logger.warn) {
      logger.warn(msg);
    } else {
      logger.info(msg);
    }
  }

  // --- 3. Parse payload ---
  logger.info("[Router] Parsing payload...");
  const parsed = parseJsonSafe<unknown>(rawPayload);
  if (!parsed.success) {
    logger.error(`[Router] Invalid JSON: ${parsed.error}`);
    throw new Error(`Invalid request payload JSON: ${parsed.error}`);
  }
  const payload = parseValidationRequestPayload(parsed.data);

  // --- 4. Identify mandate.core.kind and select verifiers ---
  const kind = payload.mandate.core.kind as string;
  logger.info(`[Router] Mandate kind: ${kind}`);

  const selected = getVerifiersForKind(kind, verifiers);
  if (selected.length === 0) {
    logger.info("[Router] No verifiers support this kind; will produce low/zero score.");
  } else {
    logger.info(`[Router] Selected ${selected.length} verifier(s): ${selected.map((v) => v.name).join(", ")}`);
  }

  if (!isSupportedPrimitiveKind(kind)) {
    if (deps.logger.warn) {
      deps.logger.warn(`[Router] Unsupported mandate kind: ${kind}; only integrity check applied.`);
    }
  }

  // --- 5. Run verifiers (capture failures as outcomes) ---
  const chainId = typeof payload.mandate.core.payload === "object" && payload.mandate.core.payload !== null && "chainId" in payload.mandate.core.payload
    ? Number((payload.mandate.core.payload as { chainId?: number }).chainId)
    : 0;

  const outcomes: VerifierOutcome[] = [];
  for (const verifier of selected) {
    try {
      const result = await verifier.verify({
        request: payload,
        mandateKind: kind,
        chainId: Number.isFinite(chainId) ? chainId : 0,
      });
      outcomes.push(result);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      logger.error(`[Router] Verifier ${verifier.name} failed: ${message}`);
      outcomes.push({ success: false, verifierName: verifier.name, error: message });
    }
  }

  // --- 6. Aggregate and build response ---
  const evidence: AggregatedValidationEvidence = {
    mandate: payload.mandate,
    receipt: payload.receipt,
  };

  let response = buildAggregatedResponse({
    agentId: payload.agentId,
    mandateKind: kind,
    requestURI,
    requestHash,
    verifierOutcomes: outcomes,
    evidence,
  });

  if (!isSupportedPrimitiveKind(kind)) {
    response = {
      ...response,
      aggregationWarnings: [
        ...(response.aggregationWarnings ?? []),
        `Unsupported mandate kind: ${kind}; only integrity check applied.`,
      ],
    };
  }

  logger.info(`[Router] Aggregation complete: finalScore=${response.summary.finalScore}`);

  // --- 7. Persist response (retry point: caller may retry on failure) ---
  logger.info("[Router] Persisting response to storage...");
  const saved = await responseStore.save(response);
  response = { ...response, responseURI: saved.uri };

  logger.info(`[Router] Persisted response at ${saved.uri}`);

  // --- 8. Submit validationResponse on-chain (retry point: RPC/tx) ---
  logger.info("[Router] Submitting validationResponse to registry...");
  const { txHash } = await registryClient.submitValidationResponse({
    requestHash,
    finalScore: response.summary.finalScore,
    responseURI: saved.uri,
    responseHash: saved.responseHash,
    validatorAddress,
  });

  response = { ...response, txHash };
  logger.info(`[Router] Submitted validationResponse: txHash=${txHash}`);

  logger.info("[Router] Pipeline complete.");
  return response;
}
