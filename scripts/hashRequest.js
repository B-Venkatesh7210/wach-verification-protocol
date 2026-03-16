/**
 * Compute requestHash for a validation request payload file.
 *
 * Usage:
 *   node scripts/hashRequest.js path/to/payload.json
 *
 * This must match the router's hashing logic:
 *   requestHash = keccak256(utf8(raw_payload_text))
 */

const { keccak256, toUtf8Bytes } = require("ethers");
const fs = require("fs");
const path = require("path");

function main() {
  const relPath = process.argv[2];
  if (!relPath) {
    console.error("Usage: node scripts/hashRequest.js <path-to-json>");
    process.exit(1);
  }

  const filePath = path.resolve(process.cwd(), relPath);

  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    console.error(`Failed to read file at ${filePath}:`, e.message || e);
    process.exit(1);
  }

  try {
    const hash = keccak256(toUtf8Bytes(raw));
    console.log("File:       ", filePath);
    console.log("requestHash:", hash);
  } catch (e) {
    console.error("Failed to compute requestHash:", e.message || e);
    process.exit(1);
  }
}

main();

