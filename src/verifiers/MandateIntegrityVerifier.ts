/**
 * Mandate integrity verifier.
 *
 * Validates mandate structure, required fields, deadline, and client/server
 * signatures. Uses @quillai-network/mandates-core for signature verification
 * (mandate.verifyAll()). Never throws for validation failures; returns a
 * scored result with structured notes and evidence.
 *
 * Scoring breakdown (100 total):
 *   - Required fields present (raw, core, signatures, core.payload): 20
 *   - core.kind present and non-empty: 20
 *   - Deadline valid (not expired, or no deadline): 20
 *   - Client signature valid: 20
 *   - Server signature valid (or N/A if not required): 20
 */

import type { MandateEnvelope, MandateCoreWrapper } from "../types/mandate";
import type { Verifier, VerifierContext, VerifierResult, VerifierNote, VerifierEvidence } from "./base";

const VERIFIER_NAME = "MandateIntegrityVerifier";

/** Points per check when all five checks are used. */
const POINTS_PER_CHECK = 20;

/**
 * Result of a single structural or signature check.
 */
interface CheckResult {
  ok: boolean;
  note: VerifierNote;
  points: number;
}

/**
 * Verifier that checks mandate integrity: required fields, kind, deadline, and signatures.
 */
export class MandateIntegrityVerifier implements Verifier {
  public readonly name = VERIFIER_NAME;

  /**
   * Optional grace period in seconds added to current time when evaluating deadline.
   * E.g. 60 means a mandate is still "valid" until 60s after its deadline.
   */
  private readonly deadlineGraceSeconds: number;

  public constructor(options?: { deadlineGraceSeconds?: number }) {
    this.deadlineGraceSeconds = options?.deadlineGraceSeconds ?? 0;
  }

  public supports(_kind: string): boolean {
    return true;
  }

  public async verify(ctx: VerifierContext): Promise<VerifierResult> {
    const notes: VerifierNote[] = [];
    let score = 0;
    const checks: Record<string, boolean | string> = {};

    const mandate = ctx.request.mandate;

    // 1. Required fields (20 pts)
    const requiredCheck = checkRequiredFields(mandate);
    notes.push(requiredCheck.note);
    if (requiredCheck.ok) score += POINTS_PER_CHECK;
    checks.requiredFields = requiredCheck.ok;

    // 2. core.kind present (20 pts)
    const kindCheck = checkCoreKind(mandate.core);
    notes.push(kindCheck.note);
    if (kindCheck.ok) score += POINTS_PER_CHECK;
    checks.coreKindPresent = kindCheck.ok;
    if (kindCheck.ok && mandate.core.kind) {
      checks.coreKind = mandate.core.kind;
    }

    // 3. Deadline valid (20 pts)
    const deadlineCheck = await checkDeadline(mandate.core, this.deadlineGraceSeconds);
    notes.push(deadlineCheck.note);
    if (deadlineCheck.ok) score += POINTS_PER_CHECK;
    checks.deadlineValid = deadlineCheck.ok;

    // 4 & 5. Signatures (20 pts each) — use mandates-core when available
    const sigResult = await verifyMandateSignatures(mandate);
    notes.push(sigResult.clientNote);
    if (sigResult.clientOk) score += POINTS_PER_CHECK;
    checks.clientSignatureValid = sigResult.clientOk;

    notes.push(sigResult.serverNote);
    if (sigResult.serverOk) score += POINTS_PER_CHECK;
    checks.serverSignatureValid = sigResult.serverOk;

    const evidence: VerifierEvidence = { checks };

    const summary = score >= 100
      ? "All integrity checks passed."
      : `${score}/100: ${notes.filter((n) => n.severity === "error").length} check(s) failed.`;

    return {
      verifierName: VERIFIER_NAME,
      score: Math.round(score),
      summary,
      notes,
      evidence,
    };
  }
}

// ---------------------------------------------------------------------------
// Helpers: required fields and core.kind
// ---------------------------------------------------------------------------

function checkRequiredFields(mandate: MandateEnvelope): CheckResult {
  const missing: string[] = [];
  if (!mandate) {
    return {
      ok: false,
      note: { code: "MANDATE_MISSING", message: "Mandate object is missing.", severity: "error" },
      points: 0,
    };
  }
  if (!mandate.raw) missing.push("mandate.raw");
  if (!mandate.core) missing.push("mandate.core");
  if (!mandate.signatures) missing.push("mandate.signatures");
  if (mandate.core && typeof mandate.core === "object" && !("kind" in mandate.core)) {
    missing.push("mandate.core.kind");
  }
  if (mandate.signatures && typeof mandate.signatures.clientSignature !== "string") {
    missing.push("mandate.signatures.clientSignature");
  }

  const ok = missing.length === 0;
  return {
    ok,
    note: {
      code: ok ? "REQUIRED_FIELDS_PRESENT" : "REQUIRED_FIELDS_MISSING",
      message: ok ? "All required mandate fields are present." : `Missing: ${missing.join(", ")}.`,
      field: ok ? undefined : "mandate",
      severity: ok ? "info" : "error",
    },
    points: ok ? POINTS_PER_CHECK : 0,
  };
}

function checkCoreKind(core: MandateCoreWrapper | undefined): CheckResult {
  if (!core || typeof core !== "object") {
    return {
      ok: false,
      note: {
        code: "CORE_KIND_MISSING",
        message: "mandate.core is missing or invalid.",
        field: "mandate.core.kind",
        severity: "error",
      },
      points: 0,
    };
  }
  const kind = (core as { kind?: string }).kind;
  const hasKind = typeof kind === "string" && kind.trim().length > 0;
  return {
    ok: hasKind,
    note: {
      code: hasKind ? "CORE_KIND_PRESENT" : "CORE_KIND_MISSING",
      message: hasKind ? `mandate.core.kind is present: ${kind}.` : "mandate.core.kind is missing or empty.",
      field: "mandate.core.kind",
      severity: hasKind ? "info" : "error",
    },
    points: hasKind ? POINTS_PER_CHECK : 0,
  };
}

// ---------------------------------------------------------------------------
// Helper: deadline
// ---------------------------------------------------------------------------

async function checkDeadline(
  core: MandateCoreWrapper | undefined,
  graceSeconds: number,
): Promise<CheckResult> {
  if (!core || typeof core !== "object") {
    return {
      ok: false,
      note: {
        code: "DEADLINE_CHECK_SKIPPED",
        message: "Cannot check deadline: mandate.core is missing.",
        severity: "error",
      },
      points: 0,
    };
  }

  const deadlineFromCore = typeof (core as { deadline?: number }).deadline === "number"
    ? (core as { deadline: number }).deadline
    : undefined;
  const payload = (core as { payload?: { deadline?: number } }).payload;
  const deadlineFromPayload = payload && typeof payload === "object" && typeof payload.deadline === "number"
    ? payload.deadline
    : undefined;

  const deadlineSeconds = deadlineFromCore ?? deadlineFromPayload;
  if (deadlineSeconds == null) {
    return {
      ok: true,
      note: {
        code: "DEADLINE_NOT_SET",
        message: "No deadline set; check passed.",
        severity: "info",
      },
      points: POINTS_PER_CHECK,
    };
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const effectiveDeadline = deadlineSeconds + graceSeconds;
  const ok = nowSeconds <= effectiveDeadline;

  return {
    ok,
    note: {
      code: ok ? "DEADLINE_VALID" : "DEADLINE_EXPIRED",
      message: ok
        ? `Deadline is in the future (${effectiveDeadline - nowSeconds}s remaining).`
        : `Deadline expired (was ${deadlineSeconds}, now ${nowSeconds}).`,
      field: "mandate.core.deadline",
      severity: ok ? "info" : "error",
    },
    points: ok ? POINTS_PER_CHECK : 0,
  };
}

// ---------------------------------------------------------------------------
// Helper: signatures via @quillai-network/mandates-core
// ---------------------------------------------------------------------------

/**
 * Verify client and server signatures using the mandates-core SDK.
 *
 * Assumption: Mandate from @quillai-network/mandates-core has a verifyAll()
 * method that returns { client: { ok: boolean }, server: { ok: boolean } }.
 * If the SDK is missing or the method signature differs, we treat signature
 * checks as failed and add an explanatory note (no throw).
 */
async function verifyMandateSignatures(mandate: MandateEnvelope): Promise<{
  clientOk: boolean;
  serverOk: boolean;
  clientNote: VerifierNote;
  serverNote: VerifierNote;
}> {
  const raw = mandate.raw as unknown;
  const hasClientSig = typeof mandate.signatures?.clientSignature === "string" &&
    mandate.signatures.clientSignature.length > 0;
  const hasServerSig = typeof mandate.signatures?.serverSignature === "string" &&
    mandate.signatures.serverSignature.length > 0;

  let clientOk = false;
  let serverOk = false;

  try {
    if (typeof raw !== "object" || raw === null) {
      const notes = signatureNotes(hasClientSig, hasServerSig, false, false, "Mandate.raw is not an object.");
      return { clientOk: false, serverOk: false, ...notes };
    }
    const verifyAll = (raw as { verifyAll?: () => { client?: { ok?: boolean }; server?: { ok?: boolean } } }).verifyAll;
    if (typeof verifyAll !== "function") {
      const notes = signatureNotes(hasClientSig, hasServerSig, false, false, "Mandate.verifyAll is not available.");
      return { clientOk: false, serverOk: false, ...notes };
    }

    const result = verifyAll.call(raw);
    const client = result?.client;
    const server = result?.server;
    clientOk = hasClientSig && (client?.ok === true);
    serverOk = !hasServerSig || (server?.ok === true);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const notes = signatureNotes(hasClientSig, hasServerSig, false, false, `Signature verification threw: ${msg}`);
    return { clientOk: false, serverOk: false, ...notes };
  }

  return {
    clientOk,
    serverOk,
    ...signatureNotes(hasClientSig, hasServerSig, clientOk, serverOk),
  };
}

function signatureNotes(
  hasClientSig: boolean,
  hasServerSig: boolean,
  clientOk: boolean,
  serverOk: boolean,
  errorMessage?: string,
): { clientNote: VerifierNote; serverNote: VerifierNote } {
  if (errorMessage) {
    return {
      clientNote: {
        code: "CLIENT_SIGNATURE_ERROR",
        message: errorMessage,
        field: "mandate.signatures.clientSignature",
        severity: "error",
      },
      serverNote: {
        code: "SERVER_SIGNATURE_ERROR",
        message: errorMessage,
        field: "mandate.signatures.serverSignature",
        severity: "error",
      },
    };
  }

  return {
    clientNote: {
      code: hasClientSig && clientOk ? "CLIENT_SIGNATURE_VALID" : "CLIENT_SIGNATURE_INVALID",
      message: hasClientSig && clientOk
        ? "Client signature is valid."
        : hasClientSig
          ? "Client signature verification failed."
          : "No client signature present.",
      field: "mandate.signatures.clientSignature",
      severity: hasClientSig && clientOk ? "info" : "error",
    },
    serverNote: {
      code: !hasServerSig ? "SERVER_SIGNATURE_NA" : serverOk ? "SERVER_SIGNATURE_VALID" : "SERVER_SIGNATURE_INVALID",
      message: !hasServerSig
        ? "No server signature required; check passed."
        : serverOk
          ? "Server signature is valid."
          : "Server signature verification failed.",
      field: "mandate.signatures.serverSignature",
      severity: !hasServerSig || serverOk ? "info" : "error",
    },
  };
}
