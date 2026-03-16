/**
 * CLI entrypoint.
 *
 * This module wires up the top-level CLI commands for validation and
 * trust queries using the `commander` library.
 */

import { Command } from "commander";
import { registerValidateCommand } from "./commands/validate";
import { registerTrustCommand } from "./commands/trust";

/**
 * Run the Wach Validation Router CLI.
 *
 * TODO: Wire configuration and router construction into the commands.
 */
export async function runCli(): Promise<void> {
  const program = new Command();
  program.name("wach").description("Wach validation router CLI").version("0.1.0");

  registerValidateCommand(program);
  registerTrustCommand(program);

  await program.parseAsync(process.argv);
}

