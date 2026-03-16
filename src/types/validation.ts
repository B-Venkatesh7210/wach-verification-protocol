/**
 * Validation request and response type definitions.
 *
 * These interfaces represent the payloads flowing between the validation
 * router, verifiers, and the on-chain Validation Registry.
 */

import type { MandateEnvelope } from "./mandate";
import type { VerifierResult } from "../verifiers/base";

/**
 * Evidence describing the outcome of a `swap@1` mandate execution.
 *
 * This is intentionally structured so that verifiers can compare it to
 * the mandate payload field by field.
 */
export interface SwapReceiptEvidence {
  /** Chain id on which the swap was actually executed. */
  chainId?: number;
  /** Token address actually sent. */
  tokenIn?: string;
  /** Token address actually received. */
  tokenOut?: string;
  /** Actual input amount sent in the swap. */
  amountInExecuted?: string;
  /** Actual output amount received from the swap. */
  amountOutReceived?: string;
  /** Recipient that actually received the output tokens. */
  recipient?: string;
  /** Optional transaction hash providing on-chain evidence. */
  txHash?: string;
  /** Optional protocol or venue identifier (e.g. specific DEX). */
  venue?: string;
  /**
   * Optional raw transaction view for deeper inspection by verifiers
   * or tooling. All fields should be JSON-serializable.
   */
  rawTx?: {
    from?: string;
    to?: string;
    data?: string;
    value?: string;
  };
}

/**
 * Generic receipt input wrapper for a validation request.
 *
 * For the MVP only the `swap@1` primitive is supported, but the shape
 * is ready to be extended with additional primitives.
 */
export interface ReceiptInput {
  /** Mandate kind this receipt corresponds to. */
  kind: "swap@1";
  /** Structured evidence for a `swap@1` execution. */
  swap: SwapReceiptEvidence;
}

/**
 * Payload stored at the request URI and consumed by the router.
 *
 * This envelope ties together the agent identifier, mandate envelope,
 * and receipt evidence for a single validation.
 */
export interface ValidationRequestPayload {
  /** Identifier of the agent whose behavior is being validated. */
  agentId: string;
  /** Mandate envelope including core fields and signatures. */
  mandate: MandateEnvelope;
  /** Execution evidence matching the mandate. */
  receipt: ReceiptInput;
  /** Optional metadata for correlation and debugging. */
  meta?: {
    /** Optional opaque request identifier from the caller. */
    requestId?: string;
    /** Timestamp when the request was created (ISO-8601). */
    createdAt?: string;
    /** Optional free-form tags for routing / analytics. */
    tags?: string[];
  };
}

/**
 * Summary statistics for the aggregated validation response.
 */
export interface ValidationScoreSummary {
  /** Final 0–100 score after aggregation. */
  finalScore: number;
  /** Number of verifiers that contributed to the final score. */
  verifierCount: number;
  /** Highest individual verifier score. */
  maxScore: number;
  /** Lowest individual verifier score. */
  minScore: number;
}

/**
 * Full evidence snapshot persisted alongside the validation response.
 *
 * This captures the mandate and receipt exactly as observed at the
 * time of validation so that trust views can be reproducible.
 */
export interface AggregatedValidationEvidence {
  mandate: MandateEnvelope;
  receipt: ReceiptInput;
}

/**
 * Aggregated validation response returned by the router and stored
 * off-chain for explainability at `responseURI`.
 */
export interface AggregatedValidationResponse {
  /** Agent the validation pertains to. */
  agentId: string;
  /** Mandate kind, e.g. `swap@1`. */
  mandateKind: string;
  /** Original request URI from which the payload was fetched. */
  requestURI: string;
  /** Request hash supplied by the registry and verified off-chain. */
  requestHash: string;
  /** Score aggregation summary. */
  summary: ValidationScoreSummary;
  /** Detailed results from each verifier. */
  verifierResults: VerifierResult[];
  /** Evidence snapshot used for the scoring decision. */
  evidence: AggregatedValidationEvidence;
  /** Timestamp when the validation was computed (ISO-8601). */
  timestamp: string;
  /** URI at which this aggregated response is exposed. */
  responseURI?: string;
  /** Optional transaction hash of the on-chain validationResponse call. */
  txHash?: string;
  /** Optional warnings from aggregation (e.g. verifier errors, no results). */
  aggregationWarnings?: string[];
}

