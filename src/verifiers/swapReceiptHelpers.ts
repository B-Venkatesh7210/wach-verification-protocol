/**
 * Helpers for swap@1 receipt verification: tx fetch and ERC20 Transfer log parsing.
 *
 * Isolated so that log parsing and chain logic can be tested or extended
 * for other primitives. MVP: we parse ERC20 Transfer logs only; multi-hop
 * or internal swap decoding is out of scope and documented as a limitation.
 */

import type { Provider, TransactionReceipt, TransactionResponse } from "ethers";
import { getAddress, id } from "ethers";

/** ERC20 Transfer(address indexed from, address indexed to, uint256 value). */
export const ERC20_TRANSFER_TOPIC = id("Transfer(address,address,uint256)");

/**
 * A single parsed ERC20 Transfer event.
 */
export interface ParsedTransfer {
  /** Token contract address. */
  tokenAddress: string;
  /** Sender (indexed). */
  from: string;
  /** Receiver (indexed). */
  to: string;
  /** Amount (data; uint256). */
  value: bigint;
}

/**
 * Result of fetching a tx and its receipt (or failure reason).
 */
export interface TxAndReceipt {
  tx: TransactionResponse;
  receipt: TransactionReceipt;
}

/**
 * Normalize an address to checksum form for comparison.
 * Returns empty string if input is not a valid address.
 */
export function normalizeAddress(addr: string | undefined): string {
  if (addr == null || typeof addr !== "string") return "";
  const trimmed = addr.trim();
  if (trimmed.length < 20) return "";
  try {
    return getAddress(trimmed);
  } catch {
    return trimmed.toLowerCase();
  }
}

/**
 * Compare two addresses (case-insensitive after normalization).
 */
export function addressesEqual(a: string | undefined, b: string | undefined): boolean {
  if (a == null || b == null) return false;
  const na = normalizeAddress(a);
  const nb = normalizeAddress(b);
  return na.length > 0 && nb.length > 0 && na.toLowerCase() === nb.toLowerCase();
}

/**
 * Parse ERC20 Transfer logs from a transaction receipt.
 *
 * Each log with topic0 === Transfer(address,address,uint256) is decoded:
 * topic1 = from, topic2 = to, data = value (uint256).
 *
 * LIMITATION: Does not decode internal swaps or custom DEX events; only
 * standard ERC20 Transfer. For multi-hop swaps, we may see multiple
 * Transfer logs; the verifier can use heuristics (e.g. tokenIn sent from
 * recipient, tokenOut received by recipient) but exact path matching is
 * not guaranteed.
 */
export function parseERC20TransferLogs(receipt: TransactionReceipt): ParsedTransfer[] {
  const out: ParsedTransfer[] = [];
  const topic0 = ERC20_TRANSFER_TOPIC;

  for (const log of receipt.logs) {
    if (log.topics[0] !== topic0 || log.topics.length < 3) continue;
    try {
      const from = log.topics[1].length === 66 ? "0x" + log.topics[1].slice(26) : log.topics[1];
      const to = log.topics[2].length === 66 ? "0x" + log.topics[2].slice(26) : log.topics[2];
      const value = BigInt(log.data);
      out.push({
        tokenAddress: log.address,
        from: getAddress(from),
        to: getAddress(to),
        value,
      });
    } catch {
      // Skip malformed log
      continue;
    }
  }

  return out;
}

/**
 * Fetch transaction and receipt by hash. Returns null if not found or on RPC error.
 * Does not throw; use for verifier flow where we want to score "tx not found" instead of failing.
 */
export async function fetchTxAndReceipt(
  provider: Provider,
  txHash: string,
): Promise<TxAndReceipt | null> {
  try {
    const tx = await provider.getTransaction(txHash);
    if (!tx) return null;
    const receipt = await provider.getTransactionReceipt(txHash);
    if (!receipt) return null;
    return { tx, receipt };
  } catch {
    return null;
  }
}

/**
 * Check that actual amount is >= minimum required (e.g. minOut).
 * Uses BigInt comparison; strings are interpreted as decimal token amounts.
 */
export function amountGreaterOrEqual(actual: string | undefined, min: string | undefined): boolean {
  if (actual == null || min == null) return false;
  try {
    const a = BigInt(actual);
    const b = BigInt(min);
    return a >= b;
  } catch {
    return false;
  }
}

/**
 * Check that actual amount matches expected within optional tolerance.
 * MVP: exact match only (toleranceBps = 0). For future use, toleranceBps
 * could allow relative deviation (e.g. 50 = 0.5%).
 */
export function amountMatches(
  actual: string | undefined,
  expected: string | undefined,
  _toleranceBps?: number,
): boolean {
  if (actual == null || expected == null) return false;
  try {
    const a = BigInt(actual);
    const b = BigInt(expected);
    if (_toleranceBps == null || _toleranceBps === 0) return a === b;
    // Optional: allow tolerance (e.g. (a - b) * 10000 <= b * toleranceBps)
    const diff = a >= b ? a - b : b - a;
    const maxDiff = (b * BigInt(_toleranceBps)) / BigInt(10000);
    return diff <= maxDiff;
  } catch {
    return false;
  }
}

/**
 * From parsed Transfer logs, find the total value transferred *to* the given address
 * for the given token. Useful to infer amountOutReceived for a recipient.
 */
export function sumTransfersTo(
  transfers: ParsedTransfer[],
  tokenAddress: string,
  toAddress: string,
): bigint {
  const normToken = normalizeAddress(tokenAddress);
  const normTo = normalizeAddress(toAddress);
  let sum = BigInt(0);
  for (const t of transfers) {
    if (normalizeAddress(t.tokenAddress) !== normToken) continue;
    if (normalizeAddress(t.to) !== normTo) continue;
    sum += t.value;
  }
  return sum;
}

/**
 * From parsed Transfer logs, find the total value transferred *from* the given address
 * for the given token. Useful to infer amountInExecuted.
 */
export function sumTransfersFrom(
  transfers: ParsedTransfer[],
  tokenAddress: string,
  fromAddress: string,
): bigint {
  const normToken = normalizeAddress(tokenAddress);
  const normFrom = normalizeAddress(fromAddress);
  let sum = BigInt(0);
  for (const t of transfers) {
    if (normalizeAddress(t.tokenAddress) !== normToken) continue;
    if (normalizeAddress(t.from) !== normFrom) continue;
    sum += t.value;
  }
  return sum;
}
