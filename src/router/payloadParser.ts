/**
 * Parse and validate the validation request payload from JSON.
 *
 * Converts the parsed request URI body into a typed ValidationRequestPayload.
 * Mandate envelope is built from mandate.raw (passthrough for SDK),
 * mandate.core, and mandate.signatures. Throws PayloadParseError on invalid shape.
 */

import type { ValidationRequestPayload } from "../types/validation";
import type { MandateEnvelope } from "../types/mandate";
import type { ReceiptInput } from "../types/validation";
import { PayloadParseError } from "../utils/errors";

function hasString(obj: unknown, key: string): obj is Record<string, unknown> & { [k: string]: string } {
  return typeof obj === "object" && obj !== null && key in obj && typeof (obj as Record<string, unknown>)[key] === "string";
}

function hasObject(obj: unknown, key: string): obj is Record<string, unknown> {
  return typeof obj === "object" && obj !== null && key in obj && typeof (obj as Record<string, unknown>)[key] === "object" && (obj as Record<string, unknown>)[key] !== null;
}

/**
 * Parse and validate unknown (e.g. from JSON) into ValidationRequestPayload.
 *
 * Required: agentId (string), mandate (object with core and signatures), receipt (object with kind and swap).
 * Mandate.core must have kind and payload; mandate.signatures must have clientSignature.
 *
 * @throws PayloadParseError if structure is invalid.
 */
export function parseValidationRequestPayload(parsed: unknown): ValidationRequestPayload {
  if (parsed == null || typeof parsed !== "object") {
    throw new PayloadParseError("Payload must be an object", { received: typeof parsed });
  }

  const obj = parsed as Record<string, unknown>;

  if (!hasString(obj, "agentId")) {
    throw new PayloadParseError("Missing or invalid agentId (string)", { field: "agentId" });
  }

  if (!hasObject(obj, "mandate")) {
    throw new PayloadParseError("Missing or invalid mandate (object)", { field: "mandate" });
  }

  const mandate = obj.mandate as unknown as Record<string, unknown>;
  if (!hasObject(mandate, "core")) {
    throw new PayloadParseError("Missing or invalid mandate.core (object)", { field: "mandate.core" });
  }
  if (!hasObject(mandate, "signatures")) {
    throw new PayloadParseError("Missing or invalid mandate.signatures (object)", { field: "mandate.signatures" });
  }

  const core = mandate.core as Record<string, unknown>;
  if (typeof core.kind !== "string" || core.kind.trim().length === 0) {
    throw new PayloadParseError("Missing or invalid mandate.core.kind (string)", { field: "mandate.core.kind" });
  }

  const signatures = mandate.signatures as Record<string, unknown>;
  if (typeof signatures.clientSignature !== "string") {
    throw new PayloadParseError("Missing or invalid mandate.signatures.clientSignature (string)", {
      field: "mandate.signatures.clientSignature",
    });
  }

  if (!hasObject(obj, "receipt")) {
    throw new PayloadParseError("Missing or invalid receipt (object)", { field: "receipt" });
  }

  const receipt = obj.receipt as unknown as Record<string, unknown>;
  if (receipt.kind !== "swap@1") {
    throw new PayloadParseError("Receipt kind must be swap@1 for MVP", { field: "receipt.kind", received: receipt.kind });
  }
  if (!hasObject(receipt, "swap")) {
    throw new PayloadParseError("Missing or invalid receipt.swap (object)", { field: "receipt.swap" });
  }

  const mandateEnvelope: MandateEnvelope = {
    raw: mandate as unknown as MandateEnvelope["raw"],
    core: core as MandateEnvelope["core"],
    signatures: {
      clientSignature: signatures.clientSignature as string,
      serverSignature: typeof signatures.serverSignature === "string" ? signatures.serverSignature : undefined,
    },
    id: typeof mandate.id === "string" ? mandate.id : undefined,
    createdAt: typeof mandate.createdAt === "string" ? mandate.createdAt : undefined,
  };

  const receiptInput: ReceiptInput = {
    kind: "swap@1",
    swap: receipt.swap as ReceiptInput["swap"],
  };

  return {
    agentId: obj.agentId as string,
    mandate: mandateEnvelope,
    receipt: receiptInput,
    meta: hasObject(obj, "meta") ? (obj.meta as ValidationRequestPayload["meta"]) : undefined,
  };
}
