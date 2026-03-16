/**
 * Trust service.
 *
 * This service computes aggregate trust metrics for a given agent,
 * such as average and latest validation scores, using data from the
 * Validation Registry. Logic is reusable for CLI and API.
 */

import type { AgentTrustSnapshot } from "../types/trust";
import type { ValidationRegistryClient } from "../registry/ValidationRegistryClient";

export interface GetAgentTrustOptions {
  /** Optional tags to include in tagBreakdown (e.g. ["swap@1"]). */
  tags?: string[];
}

/**
 * Trust service encapsulating access to the Validation Registry for
 * trust and reputation calculations.
 */
export class TrustService {
  private readonly registryClient: ValidationRegistryClient;

  public constructor(registryClient: ValidationRegistryClient) {
    this.registryClient = registryClient;
  }

  /**
   * Compute a trust snapshot for a given agent identifier.
   */
  public async getAgentTrust(
    agentId: string,
    options?: GetAgentTrustOptions,
  ): Promise<AgentTrustSnapshot> {
    return this.registryClient.getAgentTrustSnapshot(agentId, {
      tags: options?.tags,
    });
  }
}

