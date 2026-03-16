/**
 * Score aggregation logic for the Router.
 *
 * Pure functions: no I/O, no side effects. Accept verifier results (and
 * optional error placeholders), compute finalScore = average(scores) with
 * deterministic rounding, and build the aggregated response object with
 * breakdown, evidence summary, and optional warnings.
 */

import type { VerifierResult, VerifierNote, VerifierEvidence } from "../verifiers/base";
import type {
  AggregatedValidationResponse,
  AggregatedValidationEvidence,
  ValidationScoreSummary,
} from "../types/validation";

/**
 * A verifier either succeeded (with a result) or failed unexpectedly (with an error message).
 * The Router can pass this union so aggregation can treat failures as score 0 and add warnings.
 */
export type VerifierOutcome =
  | VerifierResult
  | { success: false; verifierName: string; error: string };

/**
 * Single warning or note from aggregation (e.g. from verifier notes or from verifier failure).
 */
export interface AggregationWarning {
  verifierName: string;
  code: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Averaging and rounding (deterministic)
// ---------------------------------------------------------------------------

/**
 * Compute the arithmetic mean of scores. Returns 0 for empty array.
 */
export function averageScores(scores: number[]): number {
  if (scores.length === 0) return 0;
  const sum = scores.reduce((a, b) => a + b, 0);
  return sum / scores.length;
}

/**
 * Round a score to an integer in [0, 100] in a deterministic way.
 * Uses standard rounding (0.5 rounds up); same input always yields same output.
 */
export function roundFinalScore(score: number): number {
  const rounded = Math.round(score);
  if (rounded < 0) return 0;
  if (rounded > 100) return 100;
  return rounded;
}

/**
 * Compute final score from an array of verifier scores: average then round.
 * Pure and deterministic.
 */
export function computeFinalScore(scores: number[]): number {
  return roundFinalScore(averageScores(scores));
}

// ---------------------------------------------------------------------------
// Collecting warnings from outcomes
// ---------------------------------------------------------------------------

/**
 * Collect all notes with severity "warning" or "error" from successful results,
 * plus a synthetic warning for each failed verifier outcome.
 */
export function collectWarnings(outcomes: VerifierOutcome[]): AggregationWarning[] {
  const warnings: AggregationWarning[] = [];

  for (const o of outcomes) {
    if (isFailedOutcome(o)) {
      warnings.push({
        verifierName: o.verifierName,
        code: "VERIFIER_ERROR",
        message: o.error,
      });
      continue;
    }
    for (const note of o.notes ?? []) {
      if (note.severity === "warning" || note.severity === "error") {
        warnings.push({
          verifierName: o.verifierName,
          code: note.code,
          message: note.message,
        });
      }
    }
  }

  return warnings;
}

// ---------------------------------------------------------------------------
// Evidence summary
// ---------------------------------------------------------------------------

/**
 * Extract and merge evidence from all successful verifier results into a single
 * object keyed by verifier name. Failed outcomes are omitted.
 */
export function extractEvidenceSummary(outcomes: VerifierOutcome[]): Record<string, VerifierEvidence | undefined> {
  const summary: Record<string, VerifierEvidence | undefined> = {};
  for (const o of outcomes) {
    if (isFailedOutcome(o)) continue;
    if (o.verifierName && o.evidence != null) {
      summary[o.verifierName] = o.evidence;
    }
  }
  return summary;
}

// ---------------------------------------------------------------------------
// Normalize outcomes to results (synthetic result for failures)
// ---------------------------------------------------------------------------

function isFailedOutcome(o: VerifierOutcome): o is { success: false; verifierName: string; error: string } {
  return "success" in o && o.success === false;
}

/**
 * Convert outcomes to a uniform VerifierResult[]. Failed outcomes become a
 * synthetic result with score 0 and a single error note.
 */
export function normalizeOutcomesToResults(outcomes: VerifierOutcome[]): VerifierResult[] {
  return outcomes.map((o) => {
    if (isFailedOutcome(o)) {
      return {
        verifierName: o.verifierName,
        score: 0,
        summary: `Verifier failed: ${o.error}`,
        notes: [
          {
            code: "VERIFIER_ERROR",
            message: o.error,
            severity: "error",
          },
        ],
      };
    }
    return o;
  });
}

/**
 * Extract numeric scores from outcomes (0 for failed).
 */
function getScores(outcomes: VerifierOutcome[]): number[] {
  return outcomes.map((o) => (isFailedOutcome(o) ? 0 : clamp(o.score)));
}

function clamp(s: number): number {
  if (s < 0) return 0;
  if (s > 100) return 100;
  return s;
}

// ---------------------------------------------------------------------------
// Build summary and full response
// ---------------------------------------------------------------------------

/**
 * Aggregate outcomes into a score summary and normalized verifier results.
 * Handles failed outcomes as score 0; adds aggregationWarnings when any failed.
 */
export function aggregateOutcomes(outcomes: VerifierOutcome[]): {
  finalScore: number;
  summary: ValidationScoreSummary;
  verifierResults: VerifierResult[];
  aggregationWarnings: string[];
} {
  const verifierResults = normalizeOutcomesToResults(outcomes);
  const scores = getScores(outcomes);
  const finalScore = computeFinalScore(scores);

  const validScores = scores.filter((_, i) => !isFailedOutcome(outcomes[i]));
  const count = validScores.length;
  const maxScore = count > 0 ? Math.max(...validScores) : 0;
  const minScore = count > 0 ? Math.min(...validScores) : 0;

  const summary: ValidationScoreSummary = {
    finalScore,
    verifierCount: outcomes.length,
    maxScore,
    minScore,
  };

  const warnings = collectWarnings(outcomes);
  const aggregationWarnings = warnings.map((w) => `[${w.verifierName}] ${w.code}: ${w.message}`);

  return {
    finalScore,
    summary,
    verifierResults,
    aggregationWarnings,
  };
}

/**
 * Parameters required to build the full aggregated response.
 */
export interface BuildAggregatedResponseParams {
  agentId: string;
  mandateKind: string;
  requestURI: string;
  requestHash: string;
  verifierOutcomes: VerifierOutcome[];
  evidence: AggregatedValidationEvidence;
  timestamp?: string;
}

/**
 * Build the full AggregatedValidationResponse from aggregation inputs.
 * Uses aggregateOutcomes() for scoring and breakdown; adds optional
 * aggregationWarnings to the response. Timestamp defaults to now (ISO-8601).
 */
export function buildAggregatedResponse(params: BuildAggregatedResponseParams): AggregatedValidationResponse {
  const { agentId, mandateKind, requestURI, requestHash, verifierOutcomes, evidence } = params;
  const timestamp = params.timestamp ?? new Date().toISOString();

  const { summary, verifierResults, aggregationWarnings } = aggregateOutcomes(verifierOutcomes);

  return {
    agentId,
    mandateKind,
    requestURI,
    requestHash,
    summary,
    verifierResults,
    evidence,
    timestamp,
    aggregationWarnings: aggregationWarnings.length > 0 ? aggregationWarnings : undefined,
  };
}
