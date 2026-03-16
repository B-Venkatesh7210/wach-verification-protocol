/**
 * ERC-8004 Validation Registry contract integration.
 *
 * Isolates all contract interactions here; no business logic. Typed wrappers
 * around ethers calls. Where the deployed contract may differ from the spec,
 * TODOs and comments call out the assumptions.
 */

import type { Contract, ContractRunner, InterfaceAbi } from "ethers";
import { Contract as EthersContract } from "ethers";

// Minimal ABI for validationResponse, getSummary, getValidationStatus,
// getAgentValidations, getValidatorRequests, and ValidationRequest / ValidationResponse events.
// TODO: If your deployed contract uses different parameter names or overloads, update this ABI.
import ValidationRegistryAbi from "./abis/ValidationRegistry.json";

const ABI = ValidationRegistryAbi as InterfaceAbi;

// ---------------------------------------------------------------------------
// Typed argument and result types
// ---------------------------------------------------------------------------

/**
 * Arguments for submitting a validation response (ERC-8004 validationResponse).
 *
 * TODO: Confirm with deployed contract. Spec says response is uint8 (0–100),
 * responseURI and responseHash optional (empty string / zero bytes32 if omitted).
 */
export interface ValidationResponseParams {
  /** Commitment to the request payload (keccak256). */
  requestHash: string;
  /** Validation score 0–100. */
  response: number;
  /** Optional URI to off-chain response document. */
  responseURI: string;
  /** Optional keccak256 of response document; use zero hash if not used. */
  responseHash: string;
  /**
   * Optional tag for categorization.
   *
   * NOTE: The deployed Base Sepolia registry expects a bytes32 tag. We default
   * to bytes32(0) when not provided by callers to avoid invalid BytesLike
   * errors from ethers.
   */
  tag?: string;
}

/**
 * Result of getValidationStatus(requestHash).
 *
 * TODO: Event/output parameter names may vary by implementation.
 */
export interface ValidationStatusResult {
  validatorAddress: string;
  agentId: bigint;
  response: number;
  responseHash: string;
  tag: string;
  lastUpdate: bigint;
}

/**
 * Result of getSummary(agentId, validatorAddresses?, tag?).
 *
 * TODO: Return type may vary; some implementations use different types for average.
 */
export interface AgentSummaryResult {
  count: bigint;
  averageResponse: number;
}

/**
 * Parsed ValidationRequest event (when listening for new requests).
 *
 * TODO: Indexed vs non-indexed parameter names may differ by contract version.
 */
export interface ValidationRequestEvent {
  validatorAddress: string;
  agentId: bigint;
  requestURI: string;
  requestHash: string;
}

// ---------------------------------------------------------------------------
// Contract instantiation
// ---------------------------------------------------------------------------

/**
 * Create a contract instance connected to the Validation Registry.
 *
 * @param address - Registry contract address.
 * @param runner - Signer (for writes) or Provider (read-only). Use signer for submitValidationResponse.
 */
export function createValidationRegistryContract(
  address: string,
  runner: ContractRunner,
): Contract {
  return new EthersContract(address, ABI, runner);
}

// ---------------------------------------------------------------------------
// Write: validationResponse
// ---------------------------------------------------------------------------

/**
 * Submit a validation response to the registry.
 *
 * Caller must use a signer (e.g. wallet) that is the validatorAddress from
 * the corresponding validationRequest. Reverts if not the designated validator.
 *
 * TODO: Some deployments may use a different function name or signature
 * (e.g. different order of params or optional encoding of responseHash).
 */
export async function submitValidationResponse(
  contract: Contract,
  params: ValidationResponseParams,
): Promise<{ txHash: string }> {
  // The contract ABI expects tag as bytes32, so ensure we always pass a
  // well-formed bytes32 value. Default to bytes32(0) when no semantic tag
  // is provided by the caller.
  const tag =
    params.tag && params.tag !== ""
      ? params.tag
      : "0x0000000000000000000000000000000000000000000000000000000000000000";
  const tx = await contract.validationResponse(
    params.requestHash,
    params.response,
    params.responseURI,
    params.responseHash,
    tag,
  );
  const receipt = await tx.wait();
  const txHash = typeof receipt?.hash === "string" ? receipt.hash : (tx as { hash: string }).hash;
  return { txHash };
}

// ---------------------------------------------------------------------------
// Read: getValidationStatus, getSummary, getAgentValidations, getValidatorRequests
// ---------------------------------------------------------------------------

/**
 * Get the validation status for a single request.
 *
 * TODO: Return shape may vary; some contracts return a struct with different field names.
 */
export async function getValidationStatus(
  contract: Contract,
  requestHash: string,
): Promise<ValidationStatusResult> {
  const result = await contract.getValidationStatus(requestHash);
  return {
    validatorAddress: result.validatorAddress ?? result[0],
    agentId: result.agentId ?? result[1],
    response: Number(result.response ?? result[2]),
    responseHash: result.responseHash ?? result[3],
    tag: result.tag ?? result[4],
    lastUpdate: result.lastUpdate ?? result[5],
  };
}

/**
 * Get aggregated validation summary for an agent.
 *
 * @param agentId - Agent id (uint256; pass as string or bigint).
 * @param validatorAddresses - Optional filter by validator addresses; empty array = no filter.
 * @param tag - Optional tag filter; empty string = no filter.
 *
 * TODO: Spec says getSummary(agentId, validatorAddresses, tag). Some implementations
 * may use different ordering or omit optional params.
 */
export async function getAgentSummary(
  contract: Contract,
  agentId: string | bigint,
  options?: {
    validatorAddresses?: string[];
    tag?: string;
  },
): Promise<AgentSummaryResult> {
  const id = typeof agentId === "string" ? BigInt(agentId) : agentId;
  const validatorAddresses = options?.validatorAddresses ?? [];
  // Tag is bytes32 on-chain. For MVP we do not filter by tag and pass bytes32(0).
  const zeroTag = "0x" + "0".repeat(64);

  const result = await contract.getSummary(id, validatorAddresses, zeroTag);
  return {
    count: result.count ?? result[0],
    averageResponse: Number(result.averageResponse ?? result[1]),
  };
}

/**
 * Get all request hashes that have been validated for an agent.
 *
 * Useful to fetch individual statuses via getValidationStatus for building
 * recent observations. TODO: Return type may be bytes32[] with different naming.
 */
export async function getAgentValidationRequestHashes(
  contract: Contract,
  agentId: string | bigint,
): Promise<string[]> {
  const id = typeof agentId === "string" ? BigInt(agentId) : agentId;
  const hashes = await contract.getAgentValidations(id);
  return Array.isArray(hashes) ? hashes.map((h: string) => h) : [];
}

/**
 * Get all request hashes targeting a given validator.
 *
 * Useful for the router to discover pending requests. TODO: Parameter name
 * may differ (e.g. validator vs validatorAddress).
 */
export async function getValidatorRequestHashes(
  contract: Contract,
  validatorAddress: string,
): Promise<string[]> {
  const hashes = await contract.getValidatorRequests(validatorAddress);
  return Array.isArray(hashes) ? hashes.map((h: string) => h) : [];
}

// ---------------------------------------------------------------------------
// Listen: ValidationRequest events
// ---------------------------------------------------------------------------

/**
 * Subscribe to ValidationRequest events, optionally filtered by validator address.
 *
 * The callback receives parsed event args. To process only requests targeting
 * this router, pass the router's validator address in filterValidatorAddress.
 *
 * TODO: Event name and argument order may vary by contract version. Ethers v6
 * passes decoded args in order: (validatorAddress, agentId, requestURI, requestHash, event).
 */
export function listenForValidationRequests(
  contract: Contract,
  callback: (event: ValidationRequestEvent) => void | Promise<void>,
  options?: {
    /** If set, only emit events where validatorAddress matches (e.g. this router). */
    filterValidatorAddress?: string;
  },
): () => void {
  const handler = async (...args: unknown[]): Promise<void> => {
    // Ethers v6 may pass (validatorAddress, agentId, requestURI, requestHash) or a single payload with .args.
    const payload = args[0] as { args?: unknown[] } | undefined;
    const validatorAddress = (payload?.args ? payload.args[0] : args[0]) as string;
    const agentId = (payload?.args ? payload.args[1] : args[1]) as bigint;
    const requestURI = (payload?.args ? payload.args[2] : args[2]) as string;
    const requestHash = (payload?.args ? payload.args[3] : args[3]) as string;
    if (options?.filterValidatorAddress && validatorAddress !== options.filterValidatorAddress) {
      return;
    }
    const event: ValidationRequestEvent = {
      validatorAddress: String(validatorAddress),
      agentId,
      requestURI: String(requestURI),
      requestHash: String(requestHash),
    };
    await callback(event);
  };

  contract.on("ValidationRequest", handler);
  return () => {
    contract.off("ValidationRequest", handler);
  };
}
