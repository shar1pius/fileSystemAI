#!/usr/bin/env node
import { createInterface } from "readline";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { loadConfig } from "./config/index.js";
import { moveToTrash } from "./utils/macos.js";
import { formatBytes } from "./utils/format.js";
import type { StagedData } from "./types/index.js";

function checkInteractiveTerminal(): void {
  if (!process.stdin.isTTY) {
    console.error("ERROR: This command requires an interactive terminal.");
    console.error("It can ONLY be run manually by a human.");
    process.exit(1);
  }
}

function prompt(question: string): Promise<string> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function runDelete(): Promise<void> {
  checkInteractiveTerminal();

  const config = loadConfig();
  const { stagingFile } = config;

  if (!existsSync(stagingFile)) {
    console.log("No staged items found. Nothing to delete.");
    return;
  }

  const raw = readFileSync(stagingFile, "utf-8");
  const staged: StagedData = JSON.parse(raw);

  if (staged.items.length === 0) {
    console.log("No staged items. Nothing to delete.");
    return;
  }

  console.log("\n=== Staged for Deletion ===\n");

  let totalSize = 0;
  for (const item of staged.items) {
    totalSize += item.size;
    console.log(`  ${item.path}`);
    console.log(`    Size: ${formatBytes(item.size)}`);
    if (item.reason) {
      console.log(`    Reason: ${item.reason}`);
    }
    console.log(`    Staged: ${item.staged_at}`);
    console.log();
  }

  console.log(`Total: ${staged.items.length} items, ${formatBytes(totalSize)}`);
  console.log();

  const answer = await prompt(
    'Type "CONFIRM" to move these items to Trash: '
  );

  if (answer !== "CONFIRM") {
    console.log("Aborted. No items were deleted.");
    return;
  }

  console.log("\nMoving items to Trash...\n");

  const errors: Array<{ path: string; error: string }> = [];

  for (const item of staged.items) {
    try {
      if (!existsSync(item.path)) {
        console.log(`  SKIP (not found): ${item.path}`);
        continue;
      }
      moveToTrash(item.path);
      console.log(`  TRASHED: ${item.path}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  FAILED: ${item.path} - ${msg}`);
      errors.push({ path: item.path, error: msg });
    }
  }

  // Clear staging file
  writeFileSync(stagingFile, JSON.stringify({ items: [] }, null, 2));

  console.log(
    `\nDone. ${staged.items.length - errors.length} items moved to Trash.`
  );
  if (errors.length > 0) {
    console.error(`${errors.length} items failed.`);
  }
}

const command = process.argv[2];

switch (command) {
  case "delete":
    runDelete().catch((error) => {
      console.error("Fatal error:", error);
      process.exit(1);
    });
    break;
  case "server":
  case undefined:
    // Default to running the MCP server
    import("./index.js");
    break;
  default:
    console.error(`Unknown command: ${command}`);
    console.error("Usage: filesystemai [delete|server]");
    process.exit(1);
}
