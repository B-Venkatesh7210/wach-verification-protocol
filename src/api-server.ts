/**
 * Minimal HTTP API server entrypoint for trust snapshots.
 *
 * DevRel: this is the quickest way to stand up an HTTP interface on top of
 * the same TrustService used by the CLI. It wires config → registry client
 * → TrustService → Express app and logs the startup URL.
 */

import { JsonRpcProvider, Wallet } from "ethers";
import { loadConfig } from "./config/env";
import { ValidationRegistryClient } from "./registry/ValidationRegistryClient";
import { FileResponseStore } from "./storage/ResponseStore";
import { TrustService } from "./trust/TrustService";
import { createHttpServer } from "./trust/httpServer";
import { defaultLogger } from "./utils/logging";

async function main(): Promise<void> {
  const config = loadConfig();

  const provider = new JsonRpcProvider(config.rpc.defaultRpcUrl);
  const signer = new Wallet(config.wallet.privateKey, provider);

  const registryClient = new ValidationRegistryClient({
    provider,
    signer,
    address: config.registry.validationRegistryAddress,
  });

  const trustService = new TrustService(registryClient);

  const responseStore = new FileResponseStore(
    config.responseStorage.responseStoragePath,
    config.responseStorage.responseBaseUri,
  );

  const app = createHttpServer({
    port: config.server.port,
    trustService,
    responseStore,
  });

  const port = config.server.port;
  const url = `${config.responseStorage.responseBaseUri.replace(/\/$/, "")}`;

  app.listen(port, () => {
    defaultLogger.info(`[API] Trust HTTP server listening on ${url}`);
    defaultLogger.info(`[API] Health: GET ${url}/health`);
    defaultLogger.info(`[API] Trust:  GET ${url}/trust/:agentId`);
  });
}

void main();

