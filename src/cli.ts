#!/usr/bin/env node
import { createInterface } from "readline";
import { readFileSync, writeFileSync, existsSync, rmSync } from "fs";
import { execSync } from "child_process";
import { homedir } from "os";
import { join } from "path";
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

// --- clean command ---

interface CleanableItem {
  name: string;
  path: string;
  size: number;
  type: "build" | "cache";
}

function getDirSize(dirPath: string): number {
  try {
    const output = execSync(`du -sk "${dirPath}" 2>/dev/null`, {
      encoding: "utf-8",
      timeout: 10000,
    });
    return parseInt(output.split("\t")[0]) * 1024;
  } catch {
    return 0;
  }
}

function findBuildArtifacts(): CleanableItem[] {
  const home = homedir();
  const items: CleanableItem[] = [];

  // Build artifacts in ~/code
  const codePath = join(home, "code");
  if (existsSync(codePath)) {
    const artifactNames = [
      "dist",
      "build",
      ".next",
      ".turbo",
      "target",
      "__pycache__",
      ".parcel-cache",
    ];
    const nameFlags = artifactNames.map((n) => `-name "${n}"`).join(" -o ");
    try {
      const cmd = `find "${codePath}" -maxdepth 5 -type d \\( ${nameFlags} \\) -not -path "*/node_modules/*" 2>/dev/null`;
      const output = execSync(cmd, { encoding: "utf-8", timeout: 15000 });
      for (const dir of output.trim().split("\n").filter(Boolean)) {
        const size = getDirSize(dir);
        if (size > 1024 * 1024) {
          // > 1 MB
          const dirName = dir.split("/").pop() || dir;
          items.push({ name: dirName, path: dir, size, type: "build" });
        }
      }
    } catch {
      // find timed out or failed
    }
  }

  // Dev tool caches (build-related only)
  const caches: Array<{ name: string; path: string }> = [
    { name: "npm cache", path: join(home, ".npm") },
    { name: "Homebrew cache", path: join(home, "Library/Caches/Homebrew") },
    { name: "Cargo registry", path: join(home, ".cargo/registry") },
    { name: "Cargo git", path: join(home, ".cargo/git") },
    { name: "Bun install cache", path: join(home, ".bun/install/cache") },
    { name: "uv cache", path: join(home, ".cache/uv") },
    { name: "Prisma engines", path: join(home, ".cache/prisma") },
    { name: "pre-commit cache", path: join(home, ".cache/pre-commit") },
    { name: "pip cache", path: join(home, "Library/Caches/pip") },
    { name: "CocoaPods cache", path: join(home, "Library/Caches/CocoaPods") },
  ];

  for (const cache of caches) {
    if (existsSync(cache.path)) {
      const size = getDirSize(cache.path);
      if (size > 1024 * 1024) {
        items.push({
          name: cache.name,
          path: cache.path,
          size,
          type: "cache",
        });
      }
    }
  }

  // Docker build cache
  try {
    const output = execSync(
      'docker system df --format "{{.Type}}\t{{.Size}}\t{{.Reclaimable}}" 2>/dev/null',
      { encoding: "utf-8", timeout: 10000 }
    );
    for (const line of output.trim().split("\n")) {
      const parts = line.split("\t");
      if (parts[0] === "Build Cache" && parts[1] !== "0B") {
        items.push({
          name: "Docker build cache",
          path: "docker builder prune -a -f",
          size: parseDockerSize(parts[1]),
          type: "cache",
        });
      }
    }
  } catch {
    // Docker not running
  }

  return items.sort((a, b) => b.size - a.size);
}

function parseDockerSize(sizeStr: string): number {
  const match = sizeStr.match(/([\d.]+)\s*(B|kB|KB|MB|GB|TB)/i);
  if (!match) return 0;
  const value = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  const multipliers: Record<string, number> = {
    B: 1,
    KB: 1024,
    MB: 1024 ** 2,
    GB: 1024 ** 3,
    TB: 1024 ** 4,
  };
  return Math.round(value * (multipliers[unit] || 1));
}

async function runClean(): Promise<void> {
  checkInteractiveTerminal();

  console.log("\nScanning for build artifacts and caches...\n");

  const items = findBuildArtifacts();

  if (items.length === 0) {
    console.log("Nothing to clean. Your build files are already tidy.");
    return;
  }

  const top10 = items.slice(0, 10);
  const totalSize = top10.reduce((sum, i) => sum + i.size, 0);

  console.log(
    "=== Top cleanable build artifacts & caches ===\n"
  );
  console.log(
    "  These are build outputs and package manager caches.\n" +
      "  They are safe to remove — they will be rebuilt or re-downloaded as needed.\n" +
      "  No user files, source code, or app data will be touched.\n"
  );

  for (let i = 0; i < top10.length; i++) {
    const item = top10[i];
    const tag = item.type === "build" ? "build" : "cache";
    console.log(
      `  [${i + 1}]  ${formatBytes(item.size).padStart(8)}  ${item.name}  (${tag})`
    );
    console.log(`          ${item.path}`);
  }

  console.log(`\n  Total: ${formatBytes(totalSize)} across ${top10.length} items\n`);

  const answer = await prompt(
    "Enter numbers to clean (e.g. 1,3,5 or 1-5 or 'all'), or 'q' to quit: "
  );

  if (answer.trim().toLowerCase() === "q" || answer.trim() === "") {
    console.log("Aborted.");
    return;
  }

  const selected = parseSelection(answer, top10.length);
  if (selected.length === 0) {
    console.log("No valid selection. Aborted.");
    return;
  }

  const selectedItems = selected.map((i) => top10[i - 1]);
  const selectedSize = selectedItems.reduce((sum, i) => sum + i.size, 0);

  console.log(
    `\nWill clean ${selectedItems.length} items (${formatBytes(selectedSize)}):\n`
  );
  for (const item of selectedItems) {
    console.log(`  - ${item.name} (${formatBytes(item.size)})`);
  }

  const confirm = await prompt("\nProceed? (y/n): ");
  if (confirm.trim().toLowerCase() !== "y") {
    console.log("Aborted.");
    return;
  }

  console.log();

  for (const item of selectedItems) {
    try {
      if (item.path.startsWith("docker ")) {
        // Docker build cache — run the command
        console.log(`  Cleaning ${item.name}...`);
        execSync(item.path, { encoding: "utf-8", timeout: 120000 });
        console.log(`  ✓ ${item.name} cleared`);
      } else if (existsSync(item.path)) {
        rmSync(item.path, { recursive: true, force: true });
        console.log(`  ✓ ${item.name} removed (${formatBytes(item.size)})`);
      } else {
        console.log(`  - ${item.name} (already gone)`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  ✗ ${item.name} failed: ${msg}`);
    }
  }

  console.log(`\nDone. Cleaned ${formatBytes(selectedSize)} of build artifacts and caches.`);
}

function parseSelection(input: string, max: number): number[] {
  if (input.trim().toLowerCase() === "all") {
    return Array.from({ length: max }, (_, i) => i + 1);
  }

  const nums = new Set<number>();
  for (const part of input.split(",")) {
    const trimmed = part.trim();
    const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1]);
      const end = parseInt(rangeMatch[2]);
      for (let i = start; i <= end && i <= max; i++) {
        if (i >= 1) nums.add(i);
      }
    } else {
      const n = parseInt(trimmed);
      if (n >= 1 && n <= max) nums.add(n);
    }
  }
  return Array.from(nums).sort((a, b) => a - b);
}

// --- delete command ---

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

// --- main ---

const command = process.argv[2];

switch (command) {
  case "clean":
    runClean().catch((error) => {
      console.error("Fatal error:", error);
      process.exit(1);
    });
    break;
  case "delete":
    runDelete().catch((error) => {
      console.error("Fatal error:", error);
      process.exit(1);
    });
    break;
  case "server":
  case undefined:
    import("./index.js");
    break;
  default:
    console.error(`Unknown command: ${command}`);
    console.error("Usage: filesystemai [clean|delete|server]");
    process.exit(1);
}
