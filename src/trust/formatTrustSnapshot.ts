/**
 * Format a trust snapshot for CLI or API output.
 *
 * Reusable so the same layout can power the trust CLI and a future HTTP API
 * (e.g. return as JSON or render this text in a pre block).
 */

import type { AgentTrustSnapshot } from "../types/trust";

/**
 * Format a trust snapshot as plain text for the CLI.
 * Handles missing data gracefully (no validations, null scores).
 */
export function formatTrustSnapshotText(snapshot: AgentTrustSnapshot): string {
  const lines: string[] = [];

  lines.push(`Agent ID:    ${snapshot.agentId}`);
  lines.push(`Validations: ${snapshot.validationCount}`);

  if (snapshot.validationCount === 0) {
    lines.push("");
    lines.push("No validations found for this agent.");
    return lines.join("\n");
  }

  lines.push(`Average:     ${snapshot.averageScore ?? "—"}`);
  lines.push(`Latest:      ${snapshot.latestScore ?? "—"}`);

  if (snapshot.tagBreakdown && Object.keys(snapshot.tagBreakdown).length > 0) {
    lines.push("");
    lines.push("By tag:");
    for (const [tag, summary] of Object.entries(snapshot.tagBreakdown)) {
      lines.push(`  ${tag}: ${summary.validationCount} validations, avg ${summary.averageScore}`);
    }
  }

  return lines.join("\n");
}

/**
 * Return a trust snapshot as a JSON-serializable object for API use.
 * Same shape as AgentTrustSnapshot; nulls and optional fields preserved.
 */
export function formatTrustSnapshotJson(snapshot: AgentTrustSnapshot): Record<string, unknown> {
  const out: Record<string, unknown> = {
    agentId: snapshot.agentId,
    validationCount: snapshot.validationCount,
    averageScore: snapshot.averageScore,
    latestScore: snapshot.latestScore,
  };
  if (snapshot.tagBreakdown && Object.keys(snapshot.tagBreakdown).length > 0) {
    out.tagBreakdown = snapshot.tagBreakdown;
  }
  if (snapshot.recentObservations?.length) {
    out.recentObservations = snapshot.recentObservations;
  }
  return out;
}
