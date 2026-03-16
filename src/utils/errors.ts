/**
 * Domain-specific error types.
 *
 * These error classes encode expected failure modes in the validation
 * pipeline and help separate control flow from truly exceptional cases.
 */

/**
 * Enumerated error codes used across the application.
 *
 * Using codes instead of relying purely on error messages makes it
 * easier to build robust clients and log analysis tools.
 */
export type AppErrorCode =
  | "REQUEST_HASH_MISMATCH"
  | "UNSUPPORTED_MANDATE_KIND"
  | "SIGNATURE_VERIFICATION_FAILED"
  | "RECEIPT_MISMATCH"
  | "VALIDATION_REGISTRY_ERROR"
  | "CONFIG_ERROR"
  | "REQUEST_FETCH_ERROR"
  | "PAYLOAD_PARSE_ERROR"
  | "RESPONSE_STORAGE_ERROR";

/**
 * Base shape for structured error metadata.
 */
export interface AppErrorDetails {
  /** Machine-readable error code. */
  code: AppErrorCode;
  /** Human-readable error message. */
  message: string;
  /** Optional structured context for debugging. */
  context?: Record<string, unknown>;
}

/**
 * Base error class for all domain-specific errors.
 */
export abstract class AppError extends Error implements AppErrorDetails {
  public readonly code: AppErrorCode;

  public readonly context?: Record<string, unknown>;

  protected constructor(code: AppErrorCode, message: string, context?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.context = context;
    this.name = new.target.name;
  }
}

/**
 * Error thrown when the computed request hash does not match the
 * supplied `requestHash` in the validation request.
 */
export class RequestHashMismatchError extends AppError {
  public constructor(context?: Record<string, unknown>) {
    super("REQUEST_HASH_MISMATCH", "Request hash mismatch", context);
  }
}

/**
 * Error thrown when a mandate kind is not supported by the router
 * or any registered verifiers.
 */
export class UnsupportedMandateKindError extends AppError {
  public constructor(kind: string, context?: Record<string, unknown>) {
    super("UNSUPPORTED_MANDATE_KIND", `Unsupported mandate kind: ${kind}`, {
      kind,
      ...context,
    });
  }
}

/**
 * Error representing issues with mandate signatures or integrity.
 */
export class SignatureVerificationError extends AppError {
  public constructor(message = "Mandate signature verification failed", context?: Record<string, unknown>) {
    super("SIGNATURE_VERIFICATION_FAILED", message, context);
  }
}

/**
 * Error representing mismatches between a mandate and its receipt.
 */
export class ReceiptMismatchError extends AppError {
  public constructor(message = "Receipt does not match mandate", context?: Record<string, unknown>) {
    super("RECEIPT_MISMATCH", message, context);
  }
}

/**
 * Error thrown when configuration is invalid or required env vars are missing.
 */
export class ConfigError extends AppError {
  public constructor(message: string, context?: Record<string, unknown>) {
    super("CONFIG_ERROR", message, context);
  }
}

/**
 * Error thrown when fetching the request payload from requestURI fails.
 */
export class RequestFetchError extends AppError {
  public constructor(message: string, context?: Record<string, unknown>) {
    super("REQUEST_FETCH_ERROR", message, context);
  }
}

/**
 * Error thrown when parsing or validating the request payload fails.
 */
export class PayloadParseError extends AppError {
  public constructor(message: string, context?: Record<string, unknown>) {
    super("PAYLOAD_PARSE_ERROR", message, context);
  }
}

/**
 * Error thrown when persisting or reading a response fails.
 */
export class ResponseStorageError extends AppError {
  public constructor(message: string, context?: Record<string, unknown>) {
    super("RESPONSE_STORAGE_ERROR", message, context);
  }
}


