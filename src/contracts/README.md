# Contract integration layer

This folder contains **only** contract wiring for the ERC-8004 Validation Registry. No business logic.

## ABI

- `abis/ValidationRegistry.json` — minimal ABI for:
  - `validationResponse(bytes32 requestHash, uint8 response, string responseURI, bytes32 responseHash, string tag)`
  - `getValidationStatus(bytes32 requestHash)`
  - `getSummary(uint256 agentId, address[] validatorAddresses, string tag)`
  - `getAgentValidations(uint256 agentId)`
  - `getValidatorRequests(address validatorAddress)`
  - Events: `ValidationRequest`, `ValidationResponse`

If your deployed contract uses different parameter names, order, or overloads, update the ABI and the typed wrappers in `ValidationRegistry.ts`.

## Usage

Use the helpers from `./ValidationRegistry` or `../registry/ValidationRegistryClient` (app-level client that uses these helpers).
