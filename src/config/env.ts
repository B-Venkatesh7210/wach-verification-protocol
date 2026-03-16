/**
 * Environment configuration module.
 *
 * Loads and validates environment variables with a clear separation between
 * raw env parsing and the typed application config. Extend by adding new
 * keys to RawEnv, then mapping them in buildConfig().
 */

import dotenv from "dotenv";
import { Wallet } from "ethers";
import { ConfigError } from "../utils/errors";

// ---------------------------------------------------------------------------
// Raw env parsing (no app types, no heavy validation)
// ---------------------------------------------------------------------------

/**
 * Raw environment variables as read from process.env.
 *
 * All values are strings or undefined. Optional vars may be omitted.
 * Add new env vars here and in parseRawEnv() when extending.
 */
export interface RawEnv {
  /** EOA private key for the router validator (PRIVATE_KEY or VALIDATOR_PRIVATE_KEY). */
  PRIVATE_KEY: string | undefined;
  /** Default RPC URL; used when no per-chain override exists. */
  RPC_URL: string | undefined;
  /** Per-chain RPC URLs: key = chain id (e.g. "1"), value = URL. */
  rpcUrlByChain: Record<number, string>;
  /** ERC-8004 Validation Registry contract address. */
  VALIDATION_REGISTRY_ADDRESS: string | undefined;
  /** Optional explicit validator EOA address (derived from key if not set). */
  ROUTER_VALIDATOR_ADDRESS: string | undefined;
  /** HTTP server port. */
  PORT: string | undefined;
  /** Timeout in ms for outgoing requests (e.g. fetching requestURI). */
  REQUEST_TIMEOUT_MS: string | undefined;
  /** Public base URI for response documents (RESPONSE_BASE_URI or RESPONSE_BASE_URL). */
  RESPONSE_BASE_URI: string | undefined;
  /** Local directory path for storing response bodies. */
  RESPONSE_STORAGE_PATH: string | undefined;
  /** Optional grace window in seconds for mandate deadline checks. */
  MANDATE_DEADLINE_GRACE_SECONDS: string | undefined;
  /** Optional tolerance in bps for swap min output. */
  SWAP_MIN_OUTPUT_TOLERANCE_BPS: string | undefined;
  /** Log level (info | debug | error). */
  ROUTER_LOG_LEVEL: string | undefined;
}

const RPC_URL_CHAIN_PREFIX = "RPC_URL_";

/**
 * Collects RPC_URL_<chainId> entries from the environment.
 * Example: RPC_URL_1, RPC_URL_137.
 */
function parseRpcUrlByChain(env: NodeJS.ProcessEnv): Record<number, string> {
  const out: Record<number, string> = {};
  for (const key of Object.keys(env)) {
    if (!key.startsWith(RPC_URL_CHAIN_PREFIX)) continue;
    const suffix = key.slice(RPC_URL_CHAIN_PREFIX.length);
    const chainId = Number(suffix);
    if (Number.isNaN(chainId) || suffix !== String(chainId)) continue;
    const url = env[key];
    if (typeof url === "string" && url.trim()) out[chainId] = url.trim();
  }
  return out;
}

/**
 * Reads and normalizes environment variables into a raw envelope.
 *
 * Does not validate semantics (e.g. valid URL, valid address). Use buildConfig()
 * for that. Throws ConfigError if a required variable is missing.
 */
export function parseRawEnv(env: NodeJS.ProcessEnv = process.env): RawEnv {
  // PRIVATE_KEY: support PRIVATE_KEY or legacy VALIDATOR_PRIVATE_KEY
  const PRIVATE_KEY =
    (env.PRIVATE_KEY && env.PRIVATE_KEY.trim()) ||
    (env.VALIDATOR_PRIVATE_KEY && env.VALIDATOR_PRIVATE_KEY.trim()) ||
    undefined;

  // RESPONSE_BASE_URI: support RESPONSE_BASE_URI or legacy RESPONSE_BASE_URL
  const RESPONSE_BASE_URI =
    (env.RESPONSE_BASE_URI && env.RESPONSE_BASE_URI.trim()) ||
    (env.RESPONSE_BASE_URL && env.RESPONSE_BASE_URL.trim()) ||
    undefined;

  // Local storage: RESPONSE_STORAGE_PATH or legacy RESPONSES_DATA_DIR
  const RESPONSE_STORAGE_PATH =
    (env.RESPONSE_STORAGE_PATH && env.RESPONSE_STORAGE_PATH.trim()) ||
    (env.RESPONSES_DATA_DIR && env.RESPONSES_DATA_DIR.trim()) ||
    undefined;

  return {
    PRIVATE_KEY,
    RPC_URL: env.RPC_URL?.trim(),
    rpcUrlByChain: parseRpcUrlByChain(env),
    VALIDATION_REGISTRY_ADDRESS: env.VALIDATION_REGISTRY_ADDRESS?.trim(),
    ROUTER_VALIDATOR_ADDRESS: env.ROUTER_VALIDATOR_ADDRESS?.trim(),
    PORT: env.PORT?.trim(),
    REQUEST_TIMEOUT_MS: env.REQUEST_TIMEOUT_MS?.trim(),
    RESPONSE_BASE_URI,
    RESPONSE_STORAGE_PATH,
    MANDATE_DEADLINE_GRACE_SECONDS: env.MANDATE_DEADLINE_GRACE_SECONDS?.trim(),
    SWAP_MIN_OUTPUT_TOLERANCE_BPS: env.SWAP_MIN_OUTPUT_TOLERANCE_BPS?.trim(),
    ROUTER_LOG_LEVEL: env.ROUTER_LOG_LEVEL?.trim(),
  };
}

// ---------------------------------------------------------------------------
// Typed application config
// ---------------------------------------------------------------------------

/**
 * RPC configuration: default URL plus optional per-chain overrides.
 */
export interface RpcConfig {
  /** Default RPC URL used when no chain-specific URL is set. */
  defaultRpcUrl: string;
  /** Per-chain overrides (e.g. 1 -> mainnet RPC). */
  rpcUrlByChain: Record<number, string>;
  /**
   * Returns the RPC URL to use for the given chain id.
   * Prefers per-chain override, then falls back to default.
   */
  getRpcUrl(chainId: number): string;
}

/**
 * Validation Registry configuration.
 */
export interface RegistryConfig {
  /** Address of the ERC-8004 Validation Registry contract. */
  validationRegistryAddress: string;
}

/**
 * Wallet configuration for the router's EOA validator identity.
 */
export interface WalletConfig {
  /** Private key used to sign validation responses. */
  privateKey: string;
  /** Validator EOA address (explicit from env or derived from private key). */
  validatorAddress: string;
}

/**
 * HTTP server and request behaviour.
 */
export interface ServerConfig {
  /** Port for the optional HTTP server. */
  port: number;
  /** Timeout in milliseconds for outgoing HTTP requests (e.g. requestURI fetch). */
  requestTimeoutMs: number;
}

/**
 * Response storage and URI configuration.
 */
export interface ResponseStorageConfig {
  /** Base URI used when constructing public response URIs (e.g. https://api.example.com). */
  responseBaseUri: string;
  /** Local directory path for persisting response bodies. */
  responseStoragePath: string;
}

/**
 * Scoring-related configuration knobs.
 */
export interface ScoringConfig {
  mandateDeadlineGraceSeconds: number;
  swapMinOutputToleranceBps: number;
}

/**
 * Logging verbosity configuration.
 */
export interface LoggingConfig {
  routerLogLevel: "info" | "debug" | "error";
}

/**
 * Full application configuration.
 */
export interface AppConfig {
  rpc: RpcConfig;
  registry: RegistryConfig;
  wallet: WalletConfig;
  server: ServerConfig;
  responseStorage: ResponseStorageConfig;
  scoring: ScoringConfig;
  logging: LoggingConfig;
}

// ---------------------------------------------------------------------------
// Validation helpers (lightweight, no external libs)
// ---------------------------------------------------------------------------

function requireEnv(raw: RawEnv, key: keyof RawEnv, envName: string, hint?: string): string {
  const v = raw[key];
  if (typeof v !== "string" || v.length === 0) {
    const msg = hint
      ? `Missing required env: ${envName}. ${hint}`
      : `Missing required env: ${envName}`;
    throw new ConfigError(msg, { envKey: envName });
  }
  return v;
}

function optionalEnv(raw: RawEnv, key: keyof RawEnv): string | undefined {
  const v = raw[key];
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

/** Heuristic: hex string that looks like an EVM address or private key. */
function isHexLike(s: string): boolean {
  const trimmed = s.startsWith("0x") ? s.slice(2) : s;
  return /^[0-9a-fA-F]+$/.test(trimmed) && trimmed.length >= 32;
}

/** Derive Ethereum address from private key. */
function deriveAddressFromPrivateKey(privateKey: string): string {
  try {
    return new Wallet(privateKey).address;
  } catch {
    throw new ConfigError("PRIVATE_KEY is not a valid private key", { envKey: "PRIVATE_KEY" });
  }
}

function parsePositiveInt(value: string | undefined, defaultVal: number, envName: string): number {
  if (value === undefined || value === "") return defaultVal;
  const n = Number(value);
  if (Number.isNaN(n) || n < 0 || !Number.isInteger(n)) {
    throw new ConfigError(`${envName} must be a non-negative integer`, { envKey: envName, value });
  }
  return n;
}

function parseLogLevel(value: string | undefined): "info" | "debug" | "error" {
  const v = (value ?? "info").toLowerCase();
  if (v === "debug" || v === "info" || v === "error") return v;
  return "info";
}

// ---------------------------------------------------------------------------
// Build typed config from raw env
// ---------------------------------------------------------------------------

/**
 * Builds the typed AppConfig from raw env, with validation and defaults.
 *
 * Throws ConfigError for missing required vars or invalid values.
 * Safe local-development defaults are applied for optional vars.
 */
export function buildConfig(raw: RawEnv): AppConfig {
  // --- Required ---
  const privateKey = requireEnv(
    raw,
    "PRIVATE_KEY",
    "PRIVATE_KEY",
    "Set PRIVATE_KEY (or VALIDATOR_PRIVATE_KEY) to the validator EOA private key (0x-prefixed hex).",
  );
  if (!isHexLike(privateKey)) {
    throw new ConfigError("PRIVATE_KEY must be a hex string (with or without 0x prefix).", {
      envKey: "PRIVATE_KEY",
    });
  }

  const defaultRpcUrl = requireEnv(
    raw,
    "RPC_URL",
    "RPC_URL",
    "Set RPC_URL to your default EVM RPC endpoint. Use RPC_URL_<chainId> for per-chain overrides.",
  );

  const validationRegistryAddress = requireEnv(
    raw,
    "VALIDATION_REGISTRY_ADDRESS",
    "VALIDATION_REGISTRY_ADDRESS",
    "Set to the ERC-8004 Validation Registry contract address.",
  );
  if (!isHexLike(validationRegistryAddress)) {
    throw new ConfigError("VALIDATION_REGISTRY_ADDRESS must be a valid Ethereum address.", {
      envKey: "VALIDATION_REGISTRY_ADDRESS",
    });
  }

  // --- Optional with defaults ---
  const port = parsePositiveInt(optionalEnv(raw, "PORT"), 3000, "PORT");
  const requestTimeoutMs = parsePositiveInt(
    optionalEnv(raw, "REQUEST_TIMEOUT_MS"),
    15_000,
    "REQUEST_TIMEOUT_MS",
  );

  const responseBaseUri =
    optionalEnv(raw, "RESPONSE_BASE_URI") ?? `http://localhost:${port}`;
  const responseStoragePath = optionalEnv(raw, "RESPONSE_STORAGE_PATH") ?? "./data/responses";

  const mandateDeadlineGraceSeconds = parsePositiveInt(
    optionalEnv(raw, "MANDATE_DEADLINE_GRACE_SECONDS"),
    0,
    "MANDATE_DEADLINE_GRACE_SECONDS",
  );
  const swapMinOutputToleranceBps = parsePositiveInt(
    optionalEnv(raw, "SWAP_MIN_OUTPUT_TOLERANCE_BPS"),
    0,
    "SWAP_MIN_OUTPUT_TOLERANCE_BPS",
  );

  const validatorAddress =
    optionalEnv(raw, "ROUTER_VALIDATOR_ADDRESS") ?? deriveAddressFromPrivateKey(privateKey);

  const rpcUrlByChain = { ...raw.rpcUrlByChain };

  return {
    rpc: {
      defaultRpcUrl,
      rpcUrlByChain,
      getRpcUrl(chainId: number): string {
        return rpcUrlByChain[chainId] ?? defaultRpcUrl;
      },
    },
    registry: {
      validationRegistryAddress,
    },
    wallet: {
      privateKey: privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`,
      validatorAddress,
    },
    server: {
      port,
      requestTimeoutMs,
    },
    responseStorage: {
      responseBaseUri,
      responseStoragePath,
    },
    scoring: {
      mandateDeadlineGraceSeconds,
      swapMinOutputToleranceBps,
    },
    logging: {
      routerLogLevel: parseLogLevel(raw.ROUTER_LOG_LEVEL),
    },
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Loads .env from disk, parses process.env, validates, and returns the typed config.
 *
 * Call once at startup. Throws ConfigError if required env vars are missing or invalid.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  dotenv.config();
  const raw = parseRawEnv(env);
  return buildConfig(raw);
}
