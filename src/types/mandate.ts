/**
 * Mandate-related type definitions.
 *
 * These interfaces wrap and specialize the mandate types provided by
 * the `@quillai-network/mandates-core` SDK. The goal is to provide
 * strongly-typed views focused on the `swap@1` primitive for the MVP
 * while remaining extensible to additional primitives.
 */

import type { Mandate } from "@quillai-network/mandates-core";

/**
 * Known mandate kinds for this MVP.
 *
 * For now we only support the `swap@1` primitive, but the union is
 * intentionally extensible to allow new kinds to be added without
 * breaking existing call sites.
 */
export type KnownMandateKind = "swap@1";

/**
 * All possible mandate kinds recognized by this application.
 *
 * The string extension ensures that unknown kinds can still flow
 * through the system in a type-safe way.
 */
export type MandateKind = KnownMandateKind | (string & {});

/**
 * Primitive-specific core payload for a `swap@1` mandate.
 *
 * This mirrors `mandate.core.payload` for the `swap@1` primitive and
 * provides a strongly-typed view for verifiers.
 */
export interface SwapMandatePayload {
  /** Target EVM chain for the swap. */
  chainId: number;
  /** Address of the token being sold. */
  tokenIn: string;
  /** Address of the token being bought. */
  tokenOut: string;
  /** Amount of `tokenIn` to sell, expressed as a string to avoid precision loss. */
  amountIn: string;
  /** Minimum acceptable amount of `tokenOut` to receive. */
  minOut: string;
  /** Recipient address of the output tokens. */
  recipient: string;
  /** Optional slippage constraint in basis points. */
  slippageBps?: number;
  /** Optional deadline timestamp (seconds since epoch). */
  deadline?: number;
}

/**
 * Normalized view of the core of a mandate used by the router.
 *
 * This is a discriminated union keyed by `kind`, so additional
 * primitives can be added in a type-safe manner.
 */
export type MandateCoreWrapper =
  | {
      kind: "swap@1";
      payload: SwapMandatePayload;
      deadline?: number;
    }
  | {
      /**
       * Fallback shape for mandate kinds that are not yet modeled
       * explicitly in this MVP.
       */
      kind: Exclude<MandateKind, "swap@1">;
      payload: unknown;
      deadline?: number;
    };

/**
 * Wrapper for client/server signatures associated with a mandate.
 */
export interface MandateSignatures {
  /** End-user or client signature over the mandate. */
  clientSignature: string;
  /** Optional server- or agent-side signature. */
  serverSignature?: string;
}

/**
 * High-level mandate envelope used throughout the router and verifiers.
 *
 * Instances of this type are constructed from the underlying SDK mandate
 * object at the boundaries of the system. It combines the raw mandate
 * with a normalized core view and associated signatures.
 */
export interface MandateEnvelope {
  /** Raw mandate instance from the `mandates-core` SDK. */
  raw: Mandate;
  /** Normalized core fields used for routing and verification. */
  core: MandateCoreWrapper;
  /** Client and server signatures attached to the mandate. */
  signatures: MandateSignatures;
  /** Optional identifier for correlating mandates across systems. */
  id?: string;
  /** Optional creation timestamp in ISO-8601 format. */
  createdAt?: string;
}

/**
 * Backwards-compatible alias; the application can freely use either
 * `MandateEnvelope` or `MandateWrapper` to refer to the same shape.
 */
export type MandateWrapper = MandateEnvelope;


