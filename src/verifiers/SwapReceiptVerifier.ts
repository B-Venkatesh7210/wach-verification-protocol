/**
 * Primitive receipt verifier for swap@1.
 *
 * Validates that the action receipt matches mandate.core.payload: chain,
 * tokenIn, tokenOut, amounts, recipient, and (where verifiable) deadline
 * and minOut. Uses ethers to fetch the transaction and receipt and parses
 * ERC20 Transfer logs to support evidence when receipt fields are missing.
 *
 * Scoring breakdown (100 total):
 *   - Mandate is swap@1 and receipt has txHash: 10
 *   - Transaction exists: 15
 *   - Transaction succeeded (status === 1): 15
 *   - Chain matches payload.chainId: 10
 *   - tokenIn matches: 15
 *   - tokenOut matches: 15
 *   - amountIn / minOut respected (receipt or logs): 10
 *   - recipient matches: 5
 *   - deadline respected (block timestamp <= deadline, if verifiable): 5
 *
 * Unverifiable or partially verifiable cases add notes and deduct points
 * instead of throwing.
 */

import type { Provider } from "ethers";
import type { SwapMandatePayload } from "../types/mandate";
import type { SwapReceiptEvidence } from "../types/validation";
import type { Verifier, VerifierContext, VerifierResult, VerifierNote, VerifierEvidence } from "./base";
import {
  fetchTxAndReceipt,
  parseERC20TransferLogs,
  normalizeAddress,
  addressesEqual,
  amountGreaterOrEqual,
  amountMatches,
  sumTransfersTo,
  sumTransfersFrom,
  type TxAndReceipt,
  type ParsedTransfer,
} from "./swapReceiptHelpers";

const VERIFIER_NAME = "SwapReceiptVerifier";

const PTS_KIND_AND_TXHASH = 10;
const PTS_TX_EXISTS = 15;
const PTS_TX_SUCCEEDED = 15;
const PTS_CHAIN_MATCH = 10;
const PTS_TOKEN_IN = 15;
const PTS_TOKEN_OUT = 15;
const PTS_AMOUNTS = 10;
const PTS_RECIPIENT = 5;
const PTS_DEADLINE = 5;

export interface SwapReceiptVerifierOptions {
  /**
   * Provider or function to get a provider for a given chainId.
   * If absent, on-chain checks (tx fetch, logs) are skipped and score is reduced with notes.
   */
  getProvider?: (chainId: number) => Provider;
  /** Tolerance in bps for amount comparison (0 = exact). */
  amountToleranceBps?: number;
}

/**
 * Verifier that validates swap@1 receipts against mandate.core.payload.
 */
export class SwapReceiptVerifier implements Verifier {
  public readonly name = VERIFIER_NAME;
  private readonly getProvider?: (chainId: number) => Provider;
  private readonly amountToleranceBps: number;

  public constructor(options?: SwapReceiptVerifierOptions) {
    this.getProvider = options?.getProvider;
    this.amountToleranceBps = options?.amountToleranceBps ?? 0;
  }

  public supports(kind: string): boolean {
    return kind === "swap@1";
  }

  public async verify(ctx: VerifierContext): Promise<VerifierResult> {
    const notes: VerifierNote[] = [];
    let score = 0;
    const evidence: Record<string, unknown> = {
      txHash: undefined,
      chainId: undefined,
      txExists: false,
      txSucceeded: false,
      tokenInMatch: false,
      tokenOutMatch: false,
      amountInMatch: false,
      minOutRespected: false,
      recipientMatch: false,
      deadlineRespected: undefined,
      transferLogCount: 0,
      parsedTransfers: [],
    };

    const mandate = ctx.request.mandate;
    const receiptEvidence = ctx.request.receipt?.swap as SwapReceiptEvidence | undefined;

    // --- 1. Mandate must be swap@1 and receipt must have txHash (10 pts) ---
    if (mandate.core?.kind !== "swap@1") {
      notes.push({
        code: "KIND_NOT_SWAP1",
        message: "Mandate kind is not swap@1; this verifier only supports swap@1.",
        field: "mandate.core.kind",
        severity: "error",
      });
      return buildResult(notes, 0, evidence);
    }

    const payload = mandate.core.payload as SwapMandatePayload;
    if (!payload) {
      notes.push({
        code: "PAYLOAD_MISSING",
        message: "mandate.core.payload is missing.",
        field: "mandate.core.payload",
        severity: "error",
      });
      return buildResult(notes, 0, evidence);
    }

    if (!receiptEvidence?.txHash || typeof receiptEvidence.txHash !== "string" || receiptEvidence.txHash.trim().length === 0) {
      notes.push({
        code: "TXHASH_MISSING",
        message: "Receipt must contain txHash for MVP on-chain verification.",
        field: "receipt.swap.txHash",
        severity: "error",
      });
      return buildResult(notes, 0, evidence);
    }

    score += PTS_KIND_AND_TXHASH;
    notes.push({ code: "KIND_AND_TXHASH_OK", message: "Mandate is swap@1 and receipt has txHash.", severity: "info" });
    evidence.txHash = receiptEvidence.txHash;

    const chainId = payload.chainId ?? ctx.chainId;
    evidence.chainId = chainId;

    const provider = this.getProvider?.(chainId);
    let txAndReceipt: TxAndReceipt | null = null;
    let transfers: ParsedTransfer[] = [];

    if (provider) {
      txAndReceipt = await fetchTxAndReceipt(provider, receiptEvidence.txHash);
      if (txAndReceipt) {
        transfers = parseERC20TransferLogs(txAndReceipt.receipt);
        evidence.transferLogCount = transfers.length;
        evidence.parsedTransfers = transfers.map((t) => ({
          token: t.tokenAddress,
          from: t.from,
          to: t.to,
          value: t.value.toString(),
        }));
      }
    } else {
      notes.push({
        code: "PROVIDER_UNAVAILABLE",
        message: "No RPC provider available for this chain; on-chain checks skipped.",
        severity: "warning",
      });
    }

    // --- 2. Transaction exists (15 pts) ---
    if (!txAndReceipt) {
      if (provider) {
        notes.push({
          code: "TX_NOT_FOUND",
          message: "Transaction not found or RPC error.",
          field: "receipt.swap.txHash",
          severity: "error",
        });
      }
    } else {
      score += PTS_TX_EXISTS;
      notes.push({ code: "TX_EXISTS", message: "Transaction found on-chain.", severity: "info" });
      evidence.txExists = true;

      // --- 3. Transaction succeeded (15 pts) ---
      const status = txAndReceipt.receipt.status;
      const succeeded = status === 1;
      if (succeeded) {
        score += PTS_TX_SUCCEEDED;
        notes.push({ code: "TX_SUCCEEDED", message: "Transaction succeeded (status 1).", severity: "info" });
        evidence.txSucceeded = true;
      } else {
        notes.push({
          code: "TX_FAILED",
          message: "Transaction reverted or failed.",
          field: "receipt",
          severity: "error",
        });
      }

      // --- 4. Chain matches (10 pts) ---
      if (provider) {
        try {
          const network = await provider.getNetwork();
          const txChainId = Number(network.chainId);
          const chainMatch = Number.isFinite(chainId) && txChainId === chainId;
          if (chainMatch) {
            score += PTS_CHAIN_MATCH;
            notes.push({ code: "CHAIN_MATCH", message: `Chain id ${chainId} matches provider network.`, severity: "info" });
          } else {
            notes.push({
              code: "CHAIN_MISMATCH",
              message: `Expected chainId ${chainId}; provider network chainId ${txChainId}.`,
              field: "mandate.core.payload.chainId",
              severity: "error",
            });
          }
        } catch {
          notes.push({
            code: "CHAIN_UNVERIFIABLE",
            message: "Could not fetch provider network; chain check skipped.",
            severity: "warning",
          });
        }
      }

      // --- 5. tokenIn match (15 pts) ---
      const tokenInMatch = checkTokenInMatch(payload, receiptEvidence, transfers);
      if (tokenInMatch.ok) {
        score += PTS_TOKEN_IN;
        notes.push(tokenInMatch.note);
        evidence.tokenInMatch = true;
      } else {
        notes.push(tokenInMatch.note);
      }

      // --- 6. tokenOut match (15 pts) ---
      const tokenOutMatch = checkTokenOutMatch(payload, receiptEvidence, transfers);
      if (tokenOutMatch.ok) {
        score += PTS_TOKEN_OUT;
        notes.push(tokenOutMatch.note);
        evidence.tokenOutMatch = true;
      } else {
        notes.push(tokenOutMatch.note);
      }

      // --- 7. amountIn / minOut (10 pts) ---
      const amountsCheck = checkAmounts(
        payload,
        receiptEvidence,
        transfers,
        this.amountToleranceBps,
      );
      notes.push(amountsCheck.amountInNote);
      notes.push(amountsCheck.minOutNote);
      evidence.amountInMatch = amountsCheck.amountInOk;
      evidence.minOutRespected = amountsCheck.minOutOk;
      const amountInPassOrNA = amountsCheck.amountInOk || amountsCheck.amountInUnverifiable;
      const minOutPassOrNA = amountsCheck.minOutOk || amountsCheck.minOutUnverifiable;
      if (amountInPassOrNA && minOutPassOrNA) score += PTS_AMOUNTS;

      // --- 8. recipient match (5 pts) ---
      const recipientMatch = checkRecipientMatch(payload, receiptEvidence, transfers);
      if (recipientMatch.ok) {
        score += PTS_RECIPIENT;
        notes.push(recipientMatch.note);
        evidence.recipientMatch = true;
      } else {
        notes.push(recipientMatch.note);
      }

      // --- 9. deadline (5 pts) ---
      let blockTimestamp: number | undefined;
      if (provider) {
        try {
          const block = await provider.getBlock(txAndReceipt.receipt.blockNumber);
          blockTimestamp = block?.timestamp;
        } catch {
          blockTimestamp = undefined;
        }
      }
      const deadlineCheck = checkDeadlineRespected(payload, blockTimestamp);
      if (deadlineCheck.verifiable) {
        if (deadlineCheck.respected) {
          score += PTS_DEADLINE;
          notes.push(deadlineCheck.note);
          evidence.deadlineRespected = true;
        } else {
          notes.push(deadlineCheck.note);
          evidence.deadlineRespected = false;
        }
      } else {
        notes.push(deadlineCheck.note);
      }
    }

    return buildResult(notes, score, evidence as VerifierEvidence);
  }
}

function buildResult(
  notes: VerifierNote[],
  score: number,
  evidence: VerifierEvidence,
): VerifierResult {
  const summary =
    score >= 100
      ? "All receipt checks passed."
      : `${Math.round(score)}/100: receipt validation had failures or unverifiable items.`;
  return {
    verifierName: VERIFIER_NAME,
    score: Math.round(Math.min(100, Math.max(0, score))),
    summary,
    notes,
    evidence,
  };
}

function checkTokenInMatch(
  payload: SwapMandatePayload,
  receipt: SwapReceiptEvidence,
  transfers: ParsedTransfer[],
): { ok: boolean; note: VerifierNote } {
  const expected = normalizeAddress(payload.tokenIn);
  if (!expected) {
    return {
      ok: false,
      note: { code: "TOKEN_IN_INVALID", message: "Mandate tokenIn is missing or invalid.", field: "mandate.core.payload.tokenIn", severity: "error" },
    };
  }
  if (receipt.tokenIn && addressesEqual(receipt.tokenIn, payload.tokenIn)) {
    return { ok: true, note: { code: "TOKEN_IN_MATCH", message: "tokenIn matches receipt.", field: "receipt.swap.tokenIn", severity: "info" } };
  }
  const seenInLogs = transfers.some((t) => addressesEqual(t.tokenAddress, payload.tokenIn));
  if (seenInLogs) {
    return { ok: true, note: { code: "TOKEN_IN_IN_LOGS", message: "tokenIn appears in ERC20 Transfer logs.", severity: "info" } };
  }
  return {
    ok: false,
    note: {
      code: "TOKEN_IN_MISMATCH",
      message: receipt.tokenIn
        ? `Receipt tokenIn ${receipt.tokenIn} does not match mandate ${payload.tokenIn}.`
        : `Mandate tokenIn ${payload.tokenIn} not found in receipt or Transfer logs.`,
      field: "receipt.swap.tokenIn",
      severity: "error",
    },
  };
}

function checkTokenOutMatch(
  payload: SwapMandatePayload,
  receipt: SwapReceiptEvidence,
  transfers: ParsedTransfer[],
): { ok: boolean; note: VerifierNote } {
  const expected = normalizeAddress(payload.tokenOut);
  if (!expected) {
    return {
      ok: false,
      note: { code: "TOKEN_OUT_INVALID", message: "Mandate tokenOut is missing or invalid.", field: "mandate.core.payload.tokenOut", severity: "error" },
    };
  }
  if (receipt.tokenOut && addressesEqual(receipt.tokenOut, payload.tokenOut)) {
    return { ok: true, note: { code: "TOKEN_OUT_MATCH", message: "tokenOut matches receipt.", field: "receipt.swap.tokenOut", severity: "info" } };
  }
  const seenInLogs = transfers.some((t) => addressesEqual(t.tokenAddress, payload.tokenOut));
  if (seenInLogs) {
    return { ok: true, note: { code: "TOKEN_OUT_IN_LOGS", message: "tokenOut appears in ERC20 Transfer logs.", severity: "info" } };
  }
  return {
    ok: false,
    note: {
      code: "TOKEN_OUT_MISMATCH",
      message: receipt.tokenOut
        ? `Receipt tokenOut ${receipt.tokenOut} does not match mandate ${payload.tokenOut}.`
        : `Mandate tokenOut ${payload.tokenOut} not found in receipt or Transfer logs.`,
      field: "receipt.swap.tokenOut",
      severity: "error",
    },
  };
}

function checkAmounts(
  payload: SwapMandatePayload,
  receipt: SwapReceiptEvidence,
  transfers: ParsedTransfer[],
  toleranceBps: number,
): {
  amountInOk: boolean;
  minOutOk: boolean;
  amountInUnverifiable: boolean;
  minOutUnverifiable: boolean;
  amountInNote: VerifierNote;
  minOutNote: VerifierNote;
} {
  let amountInOk = false;
  let amountInUnverifiable = true;
  if (payload.amountIn != null && payload.amountIn !== "") {
    if (receipt.amountInExecuted != null && receipt.amountInExecuted !== "") {
      amountInUnverifiable = false;
      amountInOk = amountMatches(receipt.amountInExecuted, payload.amountIn, toleranceBps);
    } else if (transfers.length > 0) {
      const fromRecipient = sumTransfersFrom(transfers, payload.tokenIn, payload.recipient);
      if (fromRecipient > 0n) {
        amountInUnverifiable = false;
        amountInOk = amountMatches(fromRecipient.toString(), payload.amountIn, toleranceBps);
      }
    }
  } else {
    amountInUnverifiable = true;
    amountInOk = true;
  }

  const amountInNote: VerifierNote = amountInUnverifiable
    ? { code: "AMOUNT_IN_UNVERIFIABLE", message: "amountIn could not be verified (no receipt field or inferable from logs).", severity: "warning" }
    : amountInOk
      ? { code: "AMOUNT_IN_MATCH", message: "amountIn matches or within tolerance.", severity: "info" }
      : { code: "AMOUNT_IN_MISMATCH", message: "amountIn does not match mandate.", field: "receipt.swap.amountInExecuted", severity: "error" };

  let minOutOk = false;
  let minOutUnverifiable = true;
  if (payload.minOut != null && payload.minOut !== "") {
    if (receipt.amountOutReceived != null && receipt.amountOutReceived !== "") {
      minOutUnverifiable = false;
      minOutOk = amountGreaterOrEqual(receipt.amountOutReceived, payload.minOut);
    } else if (transfers.length > 0 && payload.recipient) {
      const toRecipient = sumTransfersTo(transfers, payload.tokenOut, payload.recipient);
      if (toRecipient >= 0n) {
        minOutUnverifiable = false;
        minOutOk = amountGreaterOrEqual(toRecipient.toString(), payload.minOut);
      }
    }
  } else {
    minOutUnverifiable = true;
    minOutOk = true;
  }

  const minOutNote: VerifierNote = minOutUnverifiable
    ? { code: "MIN_OUT_UNVERIFIABLE", message: "minOut could not be verified (no receipt field or inferable from logs). LIMITATION: multi-hop swaps may need custom decoding.", severity: "warning" }
    : minOutOk
      ? { code: "MIN_OUT_RESPECTED", message: "amountOut >= minOut.", severity: "info" }
      : { code: "MIN_OUT_VIOLATED", message: "Output amount below mandate minOut.", field: "receipt.swap.amountOutReceived", severity: "error" };

  return {
    amountInOk,
    minOutOk,
    amountInUnverifiable,
    minOutUnverifiable,
    amountInNote,
    minOutNote,
  };
}

function checkRecipientMatch(
  payload: SwapMandatePayload,
  receipt: SwapReceiptEvidence,
  transfers: ParsedTransfer[],
): { ok: boolean; note: VerifierNote } {
  const expected = normalizeAddress(payload.recipient);
  if (!expected) {
    return {
      ok: false,
      note: { code: "RECIPIENT_INVALID", message: "Mandate recipient is missing or invalid.", field: "mandate.core.payload.recipient", severity: "error" },
    };
  }
  if (receipt.recipient && addressesEqual(receipt.recipient, payload.recipient)) {
    return { ok: true, note: { code: "RECIPIENT_MATCH", message: "Recipient matches receipt.", field: "receipt.swap.recipient", severity: "info" } };
  }
  const recipientInLogs = transfers.some((t) => addressesEqual(t.to, payload.recipient));
  if (recipientInLogs) {
    return { ok: true, note: { code: "RECIPIENT_IN_LOGS", message: "Recipient appears as 'to' in Transfer logs.", severity: "info" } };
  }
  return {
    ok: false,
    note: {
      code: "RECIPIENT_MISMATCH",
      message: receipt.recipient
        ? `Receipt recipient ${receipt.recipient} does not match mandate ${payload.recipient}.`
        : `Could not determine recipient from receipt or logs.`,
      field: "receipt.swap.recipient",
      severity: "error",
    },
  };
}

/**
 * Check whether the transaction block timestamp is before the mandate deadline.
 * blockTimestamp should be from provider.getBlock(receipt.blockNumber).timestamp.
 * LIMITATION: If no deadline in mandate, we mark as N/A and do not deduct.
 */
function checkDeadlineRespected(
  payload: SwapMandatePayload,
  blockTimestamp: number | undefined,
): { verifiable: boolean; respected: boolean; note: VerifierNote } {
  const deadline = payload.deadline;
  if (deadline == null || deadline === 0) {
    return {
      verifiable: false,
      respected: true,
      note: { code: "DEADLINE_NA", message: "No deadline in mandate; check N/A.", severity: "info" },
    };
  }
  if (blockTimestamp == null) {
    return {
      verifiable: false,
      respected: true,
      note: { code: "DEADLINE_UNVERIFIABLE", message: "Block timestamp not available; deadline not verified.", severity: "warning" },
    };
  }
  const respected = blockTimestamp <= deadline;
  return {
    verifiable: true,
    respected,
    note: respected
      ? { code: "DEADLINE_RESPECTED", message: `Block timestamp ${blockTimestamp} <= deadline ${deadline}.`, severity: "info" }
      : { code: "DEADLINE_EXCEEDED", message: `Block timestamp ${blockTimestamp} > deadline ${deadline}.`, field: "mandate.core.payload.deadline", severity: "error" },
  };
}
