/**
 * Client wrapper around the ERC-8004 Validation Registry contract.
 *
 * Delegates all contract interaction to the contracts layer; this module
 * maps between app types (AgentTrustSnapshot, SubmitValidationResponseArgs)
 * and contract types.
 */

import type { Provider } from "ethers";
import { Contract, Wallet } from "ethers";
import {
  createValidationRegistryContract,
  submitValidationResponse as contractSubmitValidationResponse,
  getAgentSummary,
  type ValidationResponseParams,
} from "../contracts";
import type { AgentTrustSnapshot } from "../types/trust";

/**
 * Constructor options for the ValidationRegistryClient.
 */
export interface ValidationRegistryClientOptions {
  provider: Provider;
  signer: Wallet;
  address: string;
}

/**
 * Arguments required to submit a validation response to the registry.
 */
export interface SubmitValidationResponseArgs {
  requestHash: string;
  finalScore: number;
  responseURI: string;
  responseHash: string;
  validatorAddress: string;
  /** Optional tag for categorization (ERC-8004). */
  tag?: string;
}

/**
 * Client for the Validation Registry: submits responses and reads trust data.
 */
export class ValidationRegistryClient {
  private readonly contract: Contract;

  public constructor(options: ValidationRegistryClientOptions) {
    const runner = options.signer.connect(options.provider);
    this.contract = createValidationRegistryContract(options.address, runner);
  }

  /**
   * Submit a validation response transaction.
   */
  public async submitValidationResponse(
    args: SubmitValidationResponseArgs,
  ): Promise<{ txHash: string }> {
    const ZERO_BYTES32 = "0x0000000000000000000000000000000000000000000000000000000000000000";

    const params: ValidationResponseParams = {
      requestHash: args.requestHash,
      response: Math.min(100, Math.max(0, Math.round(args.finalScore))),
      responseURI: args.responseURI,
      // Always pass a well-formed bytes32 hash; fall back to zero hash if none
      // was computed or provided.
      responseHash: args.responseHash ?? ZERO_BYTES32,
      // The underlying contract expects bytes32 for tag. Default to bytes32(0)
      // if the router doesn't provide a tag, instead of an empty string.
      tag: args.tag && args.tag !== "" ? args.tag : ZERO_BYTES32,
    };
    return contractSubmitValidationResponse(this.contract, params);
  }

  /**
   * Fetch aggregate trust metrics for an agent from the registry.
   *
   * Uses getSummary(agentId). latestScore and recentObservations are left
   * null/undefined for MVP; they could be filled by querying events or
   * getValidationStatus for getAgentValidations(agentId).
   */
  public async getAgentTrustSnapshot(
    agentId: string,
    _options?: { tags?: string[] },
  ): Promise<AgentTrustSnapshot> {
    const summary = await getAgentSummary(this.contract, agentId);
    const count = Number(summary.count);

    return {
      agentId,
      averageScore: count > 0 ? summary.averageResponse : null,
      latestScore: count > 0 ? summary.averageResponse : null,
      validationCount: count,
    };
  }
}
