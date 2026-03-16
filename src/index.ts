/**
 * Entry point for the Wach Validation Router MVP.
 *
 * This file wires up the CLI and (optionally) the HTTP server.
 * At this stage, only minimal boilerplate is provided.
 */

import { runCli } from "./cli";

async function main(): Promise<void> {
  // TODO: In the future, optionally start the HTTP server here if desired.
  await runCli();
}

void main();

