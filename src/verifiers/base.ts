/**
 * Verifier base interfaces.
 *
 * Verifiers encapsulate modular checks over mandates and receipts and
 * return a normalized 0–100 score with structured explanations.
 */

import type { ValidationRequestPayload } from "../types/validation";

/**
 * Structured evidence object used by verifiers to capture machine-
 * readable facts that support their scoring decisions.
 */
export interface VerifierEvidence {
  /** Arbitrary structured fields; should be JSON-serializable. */
  [key: string]: unknown;
}

/**
 * A single note or observation contributing to a verifier's score.
 *
 * Notes are designed to be human-readable while still referring to
 * specific fields where possible.
 */
export interface VerifierNote {
  /** Short machine-readable code, e.g. `MANDATE_DEADLINE_EXPIRED`. */
  code: string;
  /** Human-readable explanation of this note. */
  message: string;
  /** Optional fully-qualified field name this note refers to. */
  field?: string;
  /** Severity of the note; useful for UI and debugging. */
  severity: "info" | "warning" | "error";
}

/**
 * Context object passed to each verifier, providing all data needed
 * to compute a score for a particular mandate execution.
 */
export interface VerifierContext {
  /**
   * Full validation request payload, including mandate envelope and
   * receipt evidence.
   */
  request: ValidationRequestPayload;
  /**
   * Mandate kind string (e.g. `swap@1`) derived from the envelope.
   */
  mandateKind: string;
  /**
   * Chain id inferred from configuration or the mandate itself.
   */
  chainId: number;
}

/**
 * Result returned by a verifier, including an explainable score,
 * structured notes, and optional evidence.
 */
export interface VerifierResult {
  /** Identifier of the verifier that produced this result. */
  verifierName: string;
  /** Final 0–100 score assigned by this verifier. */
  score: number;
  /**
   * Optional short summary of the verifier's conclusion, suitable
   * for compact UIs.
   */
  summary?: string;
  /**
   * Structured notes describing individual checks and deductions.
   */
  notes: VerifierNote[];
  /**
   * Optional machine-readable evidence payload that can be used for
   * debugging or richer presentations.
   */
  evidence?: VerifierEvidence;
}

/**
 * Interface implemented by all verifiers participating in the routing
 * and scoring pipeline.
 */
export interface Verifier {
  /** Human-friendly name of the verifier implementation. */
  name: string;

  /**
   * Returns true if this verifier can handle mandates of the given kind.
   */
  supports(kind: string): boolean;

  /**
   * Compute a validation score for the given context.
   *
   * Implementations should never throw for expected validation failures;
   * instead they should return a low score with meaningful details.
   */
  verify(ctx: VerifierContext): Promise<VerifierResult>;
}

