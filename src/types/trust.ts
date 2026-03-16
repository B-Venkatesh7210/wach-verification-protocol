/**
 * Trust and reputation-related type definitions.
 *
 * These interfaces are used by the trust snapshot view exposed via
 * the CLI and optional HTTP endpoints.
 */

/**
 * A single historical validation observation for an agent.
 *
 * This can be used to build richer trust views (time series, drill-downs)
 * while keeping the main snapshot lightweight.
 */
export interface AgentValidationObservation {
  /** Final score recorded for this validation (0–100). */
  score: number;
  /** Mandate kind associated with the validation, e.g. `swap@1`. */
  mandateKind: string;
  /** Timestamp when the validation occurred (ISO-8601). */
  timestamp: string;
  /** Optional on-chain transaction hash for the validation response. */
  txHash?: string;
  /** Optional link to the response URI containing full breakdown. */
  responseURI?: string;
}

/**
 * Per-tag summary (e.g. swap@1) for an agent.
 */
export interface TagSummary {
  validationCount: number;
  averageScore: number;
}

/**
 * Snapshot of aggregate trust metrics for a given agent.
 *
 * The snapshot is intentionally small but can optionally embed a small
 * window of recent observations and per-tag breakdown for richer UIs.
 */
export interface AgentTrustSnapshot {
  /** Agent identifier the snapshot refers to. */
  agentId: string;
  /** Arithmetic mean of all known validation scores, or null if none. */
  averageScore: number | null;
  /** Most recent validation score, or null if none. */
  latestScore: number | null;
  /** Total number of validations observed for this agent. */
  validationCount: number;
  /**
   * Optional list of recent observations (e.g. last N validations)
   * in reverse chronological order.
   */
  recentObservations?: AgentValidationObservation[];
  /**
   * Optional breakdown by tag (e.g. "swap@1") when requested.
   */
  tagBreakdown?: Record<string, TagSummary>;
}


