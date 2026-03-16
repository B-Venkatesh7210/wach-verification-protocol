/**
 * Contract integration layer — ERC-8004 Validation Registry only.
 */

export {
  createValidationRegistryContract,
  submitValidationResponse,
  getValidationStatus,
  getAgentSummary,
  getAgentValidationRequestHashes,
  getValidatorRequestHashes,
  listenForValidationRequests,
  type ValidationResponseParams,
  type ValidationStatusResult,
  type AgentSummaryResult,
  type ValidationRequestEvent,
} from "./ValidationRegistry";
