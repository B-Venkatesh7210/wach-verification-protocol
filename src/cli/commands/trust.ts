/**
 * `wach trust` command.
 *
 * Shows a trust snapshot for a given agent: total validations, average and
 * latest score, and optional breakdown by tag (e.g. swap@1). Reads from the
 * Validation Registry. Logic is delegated to TrustService and formatTrustSnapshot
 * so it can be reused for an API.
 */

import type { Command } from "commander";
import { JsonRpcProvider, Wallet } from "ethers";
import { loadConfig } from "../../config/env";
import { ValidationRegistryClient } from "../../registry/ValidationRegistryClient";
import { TrustService } from "../../trust/TrustService";
import { formatTrustSnapshotText, formatTrustSnapshotJson } from "../../trust/formatTrustSnapshot";

/** Tags to request for breakdown when available (e.g. swap@1). */
const DEFAULT_TAGS = ["swap@1"];

/**
 * Register the `trust` command with the CLI program.
 */
export function registerTrustCommand(program: Command): void {
  program
    .command("trust")
    .description("Show trust snapshot for an agent (validations, average/latest score, optional tags)")
    .argument("<agentId>", "Agent identifier (e.g. numeric ID from the registry)")
    .option("--json", "Output as JSON instead of plain text")
    .action(async (agentId: string, opts: { json?: boolean }) => {
      const config = loadConfig();
      const provider = new JsonRpcProvider(config.rpc.defaultRpcUrl);
      const signer = new Wallet(config.wallet.privateKey, provider);

      const registryClient = new ValidationRegistryClient({
        provider,
        signer,
        address: config.registry.validationRegistryAddress,
      });

      const trustService = new TrustService(registryClient);

      try {
        const snapshot = await trustService.getAgentTrust(agentId, {
          tags: DEFAULT_TAGS,
        });

        if (opts.json) {
          console.log(JSON.stringify(formatTrustSnapshotJson(snapshot), null, 2));
        } else {
          console.log(formatTrustSnapshotText(snapshot));
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error("Error fetching trust snapshot:", message);
        process.exitCode = 1;
      }
    });
}
