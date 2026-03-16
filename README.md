## Wach Validation Router – ERC‑8004 + Mandates

This project is an MVP validation router and trust view built on top of the **ERC‑8004 Validation Registry**, using **Wach Mandates** as the off‑chain agreement format.

It takes a **Mandate + execution receipt** and:

- Runs **integrity** and **primitive‑specific** checks
- Produces a **0–100 validation score**
- Persists a detailed **response document**
- Optionally submits a **`validationResponse`** on‑chain to an ERC‑8004 Validation Registry
- Exposes a minimal **trust snapshot CLI / HTTP endpoint** for `agentId`

---

### Features

- **Router (EOA-based)**
  - Fetches request payload from `requestURI` (supports `ipfs://`, `http(s)://`, `file://`)
  - Soft‑verifies `requestHash` (warns on mismatch, continues for “real registry” demos)
  - Parses Mandate envelope and receipt
  - Routes by `mandate.core.kind` (currently `swap@1`)
  - Aggregates per‑verifier scores into a single `finalScore` (0–100)
  - Persists a canonical JSON response and returns a `responseURI`
  - Submits `validationResponse(...)` to the ERC‑8004 Validation Registry

- **Verifiers**
  - **Mandate Integrity Verifier**
    - Validates required fields and deadlines
    - Verifies Mandate signatures via `@quillai-network/mandates-core@0.1.6`
    - Outputs score + human‑readable notes
  - **`swap@1` Primitive Receipt Verifier**
    - Loads the transaction receipt for the provided swap tx hash
    - Checks chainId, token addresses, amounts, recipient, etc. against `mandate.core.payload`
    - Outputs score + notes explaining mismatches

- **Trust / Reputation View**
  - CLI to show **average/latest score and validation count** for an `agentId` via `getSummary(...)`
  - Minimal HTTP API (`/trust/:agentId`) returning the same snapshot as JSON

- **Developer‑friendly**
  - Strongly‑typed config and Mandate/validation types
  - Canonical JSON + keccak256 hashing helpers
  - Clear separation of **router**, **verifiers**, **contracts**, **storage**, **CLI**, **trust**

---

### Architecture in 30 seconds

- **CLI / HTTP**: entry points (`src/index.ts`, `src/api-server.ts`, Commander commands)
- **Router**: orchestrates one validation request (`src/router/Router.ts`, `src/router/requestProcessor.ts`)
- **Verifiers**: pluggable modules implementing a common interface (`src/verifiers/*`)
- **Contracts**: thin ethers v6 wrappers around the ERC‑8004 Validation Registry (`src/contracts/*`)
- **Storage**: fetch request payloads + persist responses as JSON (`src/storage/*`)
- **Trust**: query on‑chain summaries and format trust snapshots (`src/trust/*`)

---

### Prerequisites

- **Node.js** ≥ 20
- **npm** (or `pnpm`/`yarn` with equivalent scripts)
- A **Base Sepolia** (or other EVM) RPC endpoint
- An EOA private key with a small amount of test ETH on the chosen network

---

### Installation

```bash
git clone <your-fork-or-repo-url> wach-validation-router
cd wach-validation-router

npm install
```

---

### Configuration

Create a `.env` file at the project root (you can copy from `.env.example`):

```bash
cp .env.example .env
```

**Key variables:**

- **Chain / RPC**

  ```env
  # Base Sepolia RPC
  RPC_URL_84532=https://sepolia.base.org
  ```

- **Validation Registry**

  ```env
  VALIDATION_REGISTRY_ADDRESS=0x8004C269D0A5647E51E121FeB226200ECE932d55
  ```

  Or your own deployed ERC‑8004 Validation Registry.

- **Wallet / Router validator**

  ```env
  PRIVATE_KEY=0x...          # EOA that will send txs for validationResponse (and optionally validationRequest)
  ROUTER_VALIDATOR_ADDRESS=0xYourEOA  # same as above, for logging/CLI ergonomics
  ```

- **Router / storage**

  ```env
  REQUEST_TIMEOUT_MS=15000

  # Where the router writes response JSON files (for canonical hashing)
  RESPONSE_STORAGE_PATH=./responses

  # Base URL that’s used to construct responseURI for persisted files
  RESPONSE_BASE_URI=http://localhost:3000/responses
  ```

You can also configure logging and other advanced options; see `src/config/env.ts` for the full schema.

---

### Core scripts

From `package.json`:

- **Build / run**

  ```bash
  # Type-check and build to dist/
  npm run build

  # Run compiled CLI
  npm start -- <command> [options]
  ```

- **Dev entrypoints**

  ```bash
  # Validate / trust via ts-node (dev)
  npm run dev -- validate ...
  npm run trust:dev -- --agent-id 123
  npm run api:dev
  ```

- **Special scripts**

  ```bash
  # Compute requestHash from a local JSON file
  node scripts/hashRequest.js path/to/request.json

  # Submit a validationRequest (if your EOA is authorized on the chosen registry)
  npm run request:dev -- <validator> <agentId> <requestURI> <requestHash>
  ```

---

### End‑to‑end flow (local payload, optional on‑chain)

#### 1) Prepare a validation request JSON

Create a JSON file in the project root, e.g. `examples/request.json`, with:

- `agentId`
- `mandate` (full envelope, including `core.kind`, `core.payload`, `signatures`)
- `receipt` (swap tx hash and any other metadata)

Your request should match the Wach Mandates schema and `@quillai-network/mandates-core@0.1.6`.

#### 2) Compute `requestHash` locally

```bash
node scripts/hashRequest.js examples/request.json
```

This prints a `0x...` `requestHash` computed as:

- `keccak256(toUtf8Bytes(raw_json))`

You’ll reuse this hash when you:

- Host the JSON at `requestURI` (e.g. IPFS), and
- Call the router’s `validate` command.

#### 3) Host the JSON at a `requestURI`

Typical options:

- **IPFS**: upload the file, use `ipfs://<CID>` as `requestURI`.
- **HTTP**: serve via any HTTP server and use `http://.../request.json`.
- **File**: use a `file://` URI pointing to a local path (useful for local-only demos).

#### 4) Run the router (validation pipeline)

With your `.env` configured:

```bash
# After build:
npm run build

# Example validate run (compiled)
node dist/index.js validate \
  --request-uri "ipfs://<your-CID>" \
  --request-hash "0xYourRequestHash" \
  --validator "0xYourValidatorEOA"
```

What happens:

1. Router fetches the JSON from `requestURI`.
2. Verifies `requestHash` against the fetched bytes:
   - If it differs, it **logs a warning** but still proceeds (for real-registry compatibility).
3. Parses the payload and extracts `mandate.core.kind` (currently supports `swap@1`).
4. Runs:
   - `MandateIntegrityVerifier`
   - `SwapReceiptVerifier`
5. Aggregates per‑verifier scores into `finalScore` (0–100).
6. Persists a canonical JSON response file to `RESPONSE_STORAGE_PATH` and builds a `responseURI` based on `RESPONSE_BASE_URI`.
7. Attempts to submit `validationResponse` on-chain.

On success you’ll see output like:

```text
[Router] Aggregation complete: finalScore=73
[Router] Persisted response at http://localhost:3000/responses/0x<requestHash>
[Router] Submitted validationResponse: txHash=0x...
```

> **Important:** On a shared Wach registry, `validationResponse` will succeed **only** if:
>
> - A `validationRequest` already exists with that `requestHash`, and  
> - The stored `validatorAddress` equals your EOA, and  
> - The registry allows your EOA to call `validationResponse`.
>
> For most Wach‑created requests on the shared registry, the validator is a Wach‑controlled EOA, so your on‑chain submit will revert.

If the contract rejects your call, the CLI will show a `CALL_EXCEPTION` with a revert reason (e.g. `"unknown"`).

---

### Trust snapshot CLI

Once there are validation responses on-chain for a given `agentId`, you can query its trust snapshot:

```bash
# Compiled
node dist/index.js trust --agent-id 123

# Or dev
npm run trust:dev -- --agent-id 123
```

Output includes:

- `agentId`
- `averageScore` (from `getSummary`)
- `latestScore` (mirrors average for MVP)
- `validationCount`

You can optionally request JSON output (see `src/cli/commands/trust.ts` and `src/trust/formatTrustSnapshot.ts`).

---

### HTTP API (Trust endpoint)

Run the API server:

```bash
# Dev
npm run api:dev

# After build
npm run api
```

Endpoints:

- `GET /health` → simple health check
- `GET /trust/:agentId` → JSON trust snapshot

The API uses the same `ValidationRegistryClient` and `TrustService` as the CLI.

---

### How to add a new verifier / new `core.kind`

The code is designed so you can easily plug in new verifiers and primitives.

#### 1) Define the new Mandate kind and payload (if needed)

In `src/types/mandate.ts`:

- Extend the `MandateKind` / payload types with your new primitive, e.g.:

```ts
export type KnownMandateKind = "swap@1" | "limitOrder@1";

export interface LimitOrderPayload {
  // your fields here
}
```

- Add a union case for the new payload in the `MandateCoreWrapper` type if necessary.

#### 2) Implement a new verifier

Create a new file under `src/verifiers`, e.g. `LimitOrderVerifier.ts`:

- Import the `Verifier` interface from `src/verifiers/base.ts`.
- Implement:

```ts
export class LimitOrderVerifier implements Verifier {
  public readonly name = "LimitOrderVerifier";

  async verify(ctx: VerificationContext): Promise<VerifierResult> {
    // Inspect ctx.request.mandate.core.payload, ctx.chainId, etc.
    // Return { success, score, notes, ... }
  }
}
```

Keep the same pattern as `MandateIntegrityVerifier` and `SwapReceiptVerifier`: never throw for “business” failures; instead, encode them as a 0‑score + notes.

#### 3) Register the new kind in `verifierSelection`

In `src/router/verifierSelection.ts`:

- Add the new kind to the supported set.
- Update `getVerifiersForKind` to include your new verifier when `kind === "limitOrder@1"`.

#### 4) Wire the new verifier into the Router

In the router factory (`src/router/index.ts`):

- Instantiate your new verifier and include it in the `verifiers` array passed into the `Router`.

Now, when a request comes in with `mandate.core.kind === "limitOrder@1"`, the router will:

- Select your new verifier(s) for that kind.
- Include their scores in the aggregation pipeline automatically.

---

### What this MVP intentionally does **not** do (yet)

To be transparent with the assignment:

- **Cannot create `validationRequest`s on the shared Wach registry**
  - The deployed Validation Registry on Base Sepolia enforces an access control on `validationRequest(...)` and currently reverts with `"Not authorized"` for typical EOAs.
  - You can create `validationRequest`s only on a registry you control (e.g. your own deployment on a dev network).

- **Cannot submit `validationResponse` for arbitrary existing requests**
  - For a given `requestHash`, the registry stores a fixed `validatorAddress`.  
  - You can only successfully call `validationResponse` when:
    - That `validatorAddress` equals your EOA, **and**
    - The registry allows your EOA to send the transaction.
  - For most Wach‑created requests on the shared registry, the validator is a Wach‑controlled EOA, so your on‑chain submit will revert.

- **Hash verification is “soft” for real‑world requests**
  - The router verifies `requestHash` against the fetched JSON, but:
    - If the hash doesn’t match (e.g. because the producer used canonical JSON or a slightly different hashing scheme), the router **logs a warning and continues**.
  - This keeps the demo usable for existing registry entries but means you should treat the registry’s `requestHash` as the ultimate source of truth.

- **Event watcher is implemented but not wired into a long‑running daemon script**
  - `ValidationRequestWatcher` exists, but the main demo path is via the `validate` CLI.
  - You could add a `router:watch` script to run it as a service if desired.

- **No explicit sybil resistance**
  - Scores are simple averages over validations; there is no weighting, identity linking, or anti‑sybil mechanism yet.
  - You could layer this on top in future work (e.g. per‑validator weights, identity registries).

---

This MVP satisfies the core assignment goals:

- **Router service** with ERC‑8004 wiring and Mandate‑aware scoring.
- **Two verifiers** (integrity + `swap@1` receipt).
- **Trust snapshot CLI / endpoint**.
- Clear documentation of how to run it and how to extend it with new verifiers and new `core.kind`s, plus explicit mention of current limitations on the shared registry.

# Wach Validation Router MVP

Minimal validation router and trust view built on top of the ERC-8004 Validation Registry for the Wach AI DevRel assignment.

## Overview

This project implements an off-chain Router service that:

- Consumes validation requests targeting a single validator address.
- Routes mandates based on `mandate.core.kind` (MVP: `swap@1` only).
- Applies two verifiers (mandate integrity and swap receipt).
- Aggregates scores into a 0–100 final validation score.
- Submits a `validationResponse` to an existing on-chain Validation Registry.
- Exposes a simple trust view (CLI and optional HTTP endpoint) for agent scores.

## Project structure

> TODO: Document the final folder structure and key modules once the implementation is complete.

## Getting started

> TODO: Add installation, environment configuration, and basic usage instructions (CLI and HTTP).

## Validation flow

> TODO: Describe the end-to-end flow from `validationRequest` to `validationResponse` including how scoring and routing work.

## Trust and reputation view

> TODO: Document how to query trust snapshots for a given `agentId`.

## Extensibility

> TODO: Explain how to add new primitives and verifiers while keeping interfaces stable.

