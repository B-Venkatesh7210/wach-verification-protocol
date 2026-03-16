/**
 * Scoring utilities.
 *
 * This module contains helpers for clamping and aggregating verifier
 * scores into a final 0–100 validation score.
 */

/**
 * Clamp a score into the 0–100 range.
 */
export function clampScore(score: number): number {
  if (score < 0) return 0;
  if (score > 100) return 100;
  return score;
}

/**
 * Compute the arithmetic average of a list of scores in the 0–100 range.
 *
 * For the MVP, scores are equally weighted.
 */
export function averageScore(scores: number[]): number {
  if (scores.length === 0) return 0;
  const sum = scores.reduce((acc, value) => acc + value, 0);
  return sum / scores.length;
}

