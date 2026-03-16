/**
 * Verifier selection by mandate kind.
 *
 * Pure helpers: given a mandate.core.kind and a list of verifiers,
 * return the subset that support that kind. Used by the Router to
 * decide which verifiers to run for each request.
 */

import type { Verifier } from "../verifiers/base";

/** Kinds that have a dedicated primitive verifier (e.g. swap@1). */
export const SUPPORTED_PRIMITIVE_KINDS = ["swap@1"] as const;

export type SupportedPrimitiveKind = (typeof SUPPORTED_PRIMITIVE_KINDS)[number];

/**
 * Return verifiers that support the given mandate kind.
 * Order is preserved; use for deterministic pipeline behaviour.
 */
export function getVerifiersForKind(kind: string, verifiers: Verifier[]): Verifier[] {
  return verifiers.filter((v) => v.supports(kind));
}

/**
 * Return the set of mandate kinds that at least one verifier supports.
 * Useful for logging and "unsupported kind" detection.
 */
export function getSupportedKinds(verifiers: Verifier[]): Set<string> {
  const kinds = new Set<string>();
  for (const v of verifiers) {
    for (const k of SUPPORTED_PRIMITIVE_KINDS) {
      if (v.supports(k)) kinds.add(k);
    }
  }
  return kinds;
}

/**
 * Return true if the kind has a dedicated primitive verifier (e.g. swap@1).
 * Used to add an aggregation warning when only integrity is run.
 */
export function isSupportedPrimitiveKind(kind: string): kind is SupportedPrimitiveKind {
  return SUPPORTED_PRIMITIVE_KINDS.includes(kind as SupportedPrimitiveKind);
}
