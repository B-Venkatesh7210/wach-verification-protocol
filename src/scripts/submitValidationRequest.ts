import { config as loadEnv } from "dotenv";
import { Contract, JsonRpcProvider, Wallet } from "ethers";

loadEnv();

/**
 * Minimal utility script to submit a validationRequest to the ERC-8004
 * Validation Registry on Base Sepolia.
 *
 * Usage (example):
 *
 *   npx ts-node src/scripts/submitValidationRequest.ts \
 *     0x24214Cf8a11e936b1cA065aA6499c645dC11e96F \
 *     5656 \
 *     "ipfs://bafkreibhnzpfyjzsw23mfx22cbfp3yyvdvqqqhik6z2cs45hymzh6m6mfa" \
 *     "0xff5ab911770dc1f3424290a990688d66b5c9e3c323aaefd9ff1dfc135876a394"
 *
 * Required environment variables:
 *   - RPC_URL_84532 (or RPC_URL): Base Sepolia RPC URL
 *   - VALIDATION_REGISTRY_ADDRESS: Validation Registry proxy address
 *   - PRIVATE_KEY: EOA that will send the transaction
 */

async function main() {
  const rpcUrl =
    process.env.RPC_URL_84532 ??
    process.env.RPC_URL ??
    (() => {
      throw new Error("RPC_URL_84532 or RPC_URL must be set in .env");
    })();

  const registryAddress =
    process.env.VALIDATION_REGISTRY_ADDRESS ??
    (() => {
      throw new Error("VALIDATION_REGISTRY_ADDRESS must be set in .env");
    })();

  const privateKey =
    process.env.PRIVATE_KEY ??
    (() => {
      throw new Error("PRIVATE_KEY must be set in .env");
    })();

  const [, , validatorArg, agentIdArg, requestUriArg, requestHashArg] = process.argv;

  if (!validatorArg || !agentIdArg || !requestUriArg || !requestHashArg) {
    // eslint-disable-next-line no-console
    console.error(
      "Usage: ts-node src/scripts/submitValidationRequest.ts <validatorAddress> <agentId> <requestURI> <requestHash>",
    );
    process.exit(1);
  }

  const validatorAddress = validatorArg;
  const agentId = BigInt(agentIdArg);
  const requestURI = requestUriArg;
  const requestHash = requestHashArg;

  if (!requestHash.startsWith("0x") || requestHash.length !== 66) {
    throw new Error(`requestHash must be a 32-byte hex string (0x + 64 hex chars), got: ${requestHash}`);
  }

  const provider = new JsonRpcProvider(rpcUrl);
  const wallet = new Wallet(privateKey, provider);

  // Simple sanity check: the wallet that sends the tx should usually be the validator.
  if (wallet.address.toLowerCase() !== validatorAddress.toLowerCase()) {
    // eslint-disable-next-line no-console
    console.warn(
      `Warning: wallet address ${wallet.address} does not match validatorAddress ${validatorAddress}. ` +
        "The registry may reject the request if it enforces specific validator policies.",
    );
  }

  const abi = [
    "function validationRequest(address validatorAddress,uint256 agentId,string requestUri,bytes32 requestHash)",
  ];

  const contract = new Contract(registryAddress, abi, wallet);

  // eslint-disable-next-line no-console
  console.log(
    `Submitting validationRequest:\n  validator=${validatorAddress}\n  agentId=${agentId.toString()}\n  requestURI=${requestURI}\n  requestHash=${requestHash}`,
  );

  const tx = await contract.validationRequest(validatorAddress, agentId, requestURI, requestHash);

  // eslint-disable-next-line no-console
  console.log(`validationRequest tx sent: ${tx.hash}`);

  const receipt = await tx.wait();

  // eslint-disable-next-line no-console
  console.log(`validationRequest confirmed in block ${receipt.blockNumber}`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});

