import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  statSync,
} from "fs";
import { dirname } from "path";
import { execSync } from "child_process";
import type { Config, StagedData } from "../types/index.js";
import { expandPath, isProtectedPath } from "../config/index.js";
import { successResult, errorResult, formatBytes } from "../utils/format.js";

function ensureStagingDir(stagingFile: string): void {
  const dir = dirname(stagingFile);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function loadStaged(stagingFile: string): StagedData {
  ensureStagingDir(stagingFile);
  if (!existsSync(stagingFile)) {
    return { items: [] };
  }
  const raw = readFileSync(stagingFile, "utf-8");
  return JSON.parse(raw);
}

function saveStaged(stagingFile: string, data: StagedData): void {
  ensureStagingDir(stagingFile);
  writeFileSync(stagingFile, JSON.stringify(data, null, 2));
}

function getItemSize(itemPath: string): number {
  try {
    const stats = statSync(itemPath);
    if (stats.isDirectory()) {
      const duOutput = execSync(`du -sk "${itemPath}" 2>/dev/null`, {
        encoding: "utf-8",
      });
      return parseInt(duOutput.split("\t")[0]) * 1024;
    }
    return stats.size;
  } catch {
    return 0;
  }
}

export function registerStagingTools(
  server: McpServer,
  config: Config
): void {
  const { stagingFile } = config;

  // stage_for_deletion
  server.tool(
    "stage_for_deletion",
    "Add an item to the deletion staging queue. Does NOT delete anything — the user must run 'filesystemai delete' manually.",
    {
      path: z.string().describe("Path to stage for deletion"),
      reason: z
        .string()
        .optional()
        .describe("Reason for staging (shown during confirmation)"),
    },
    async ({ path, reason }) => {
      try {
        const expanded = expandPath(path);

        if (!existsSync(expanded)) {
          return errorResult(
            `Path does not exist: ${expanded}`,
            "PATH_NOT_FOUND"
          );
        }

        if (isProtectedPath(expanded, config)) {
          return errorResult(
            `Path is protected and cannot be staged: ${expanded}`,
            "PATH_PROTECTED"
          );
        }

        const staged = loadStaged(stagingFile);

        if (staged.items.some((item) => item.path === expanded)) {
          return errorResult(
            `Path is already staged: ${expanded}`,
            "ALREADY_STAGED"
          );
        }

        const size = getItemSize(expanded);
        staged.items.push({
          path: expanded,
          size,
          reason,
          staged_at: new Date().toISOString(),
        });

        saveStaged(stagingFile, staged);

        return successResult({
          message: `Staged for deletion: ${expanded}`,
          size: formatBytes(size),
          staged_count: staged.items.length,
          reminder:
            "Tell the user to run 'filesystemai delete' in their terminal when ready. DO NOT attempt to execute it yourself.",
        });
      } catch (error) {
        return errorResult(error, "STAGE_FAILED");
      }
    }
  );

  // unstage
  server.tool(
    "unstage",
    "Remove an item from the deletion staging queue",
    {
      path: z.string().describe("Path to remove from staging"),
    },
    async ({ path }) => {
      try {
        const expanded = expandPath(path);
        const staged = loadStaged(stagingFile);

        const index = staged.items.findIndex(
          (item) => item.path === expanded
        );
        if (index === -1) {
          return errorResult(
            `Path is not staged: ${expanded}`,
            "NOT_STAGED"
          );
        }

        staged.items.splice(index, 1);
        saveStaged(stagingFile, staged);

        return successResult({
          message: `Removed from staging: ${expanded}`,
          staged_count: staged.items.length,
        });
      } catch (error) {
        return errorResult(error, "UNSTAGE_FAILED");
      }
    }
  );

  // get_staged
  server.tool(
    "get_staged",
    "View all currently staged items. IMPORTANT: DO NOT attempt to run 'filesystemai delete' — instruct the user to run it manually.",
    {},
    async () => {
      try {
        const staged = loadStaged(stagingFile);
        const totalSize = staged.items.reduce(
          (sum, item) => sum + item.size,
          0
        );

        return successResult({
          items: staged.items.map((item) => ({
            ...item,
            formatted_size: formatBytes(item.size),
          })),
          total_count: staged.items.length,
          total_size: totalSize,
          total_formatted: formatBytes(totalSize),
        });
      } catch (error) {
        return errorResult(error, "GET_STAGED_FAILED");
      }
    }
  );
}

export function getStagedFilePath(config: Config): string {
  return config.stagingFile;
}
