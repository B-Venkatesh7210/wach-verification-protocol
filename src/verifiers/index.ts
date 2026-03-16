/**
 * Verifiers module: mandate integrity and primitive-specific receipt verifiers.
 */

export type { Verifier, VerifierContext, VerifierResult, VerifierNote, VerifierEvidence } from "./base";
export { MandateIntegrityVerifier } from "./MandateIntegrityVerifier";
export { SwapReceiptVerifier, type SwapReceiptVerifierOptions } from "./SwapReceiptVerifier";
export {
  ERC20_TRANSFER_TOPIC,
  parseERC20TransferLogs,
  fetchTxAndReceipt,
  normalizeAddress,
  addressesEqual,
  amountGreaterOrEqual,
  amountMatches,
  sumTransfersTo,
  sumTransfersFrom,
  type ParsedTransfer,
  type TxAndReceipt,
} from "./swapReceiptHelpers";
