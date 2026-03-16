/**
 * `wach validate` command.
 *
 * This command triggers the router to process a single validation
 * request given a request URI and request hash.
 */

import type { Command } from "commander";
import { loadConfig } from "../../config/env";
import { createRouterFromConfig } from "../../router";

/**
 * Register the `validate` command with the CLI program.
 */
export function registerValidateCommand(program: Command): void {
  program
    .command("validate")
    .description("Validate a mandate and receipt using the router")
    .requiredOption("--request-uri <uri>", "Validation request URI")
    .requiredOption("--request-hash <hash>", "Validation request hash")
    .option("--validator <address>", "Validator address (defaults to wallet address)")
    .action(async (opts: { requestUri: string; requestHash: string; validator?: string }) => {
      const config = loadConfig();
      const router = createRouterFromConfig(config);
      const validatorAddress = opts.validator ?? config.wallet.validatorAddress;

      const response = await router.validateRequest({
        requestURI: opts.requestUri,
        requestHash: opts.requestHash,
        validatorAddress,
      });

      console.log("Final score:", response.summary.finalScore);
      console.log("Response URI:", response.responseURI ?? "n/a");
      console.log("Tx hash:", response.txHash ?? "n/a");
      if (response.aggregationWarnings?.length) {
        console.log("Warnings:", response.aggregationWarnings.join("; "));
      }
    });
}

