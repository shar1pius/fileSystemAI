import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { homedir } from "os";
import { join } from "path";
import type { Config } from "../types/index.js";
import { expandPath } from "../config/index.js";
import { getDiskInfo } from "../utils/macos.js";
import {
  listDirectoryEntries,
  findLargeItems,
  getItemInfo,
  searchFiles,
} from "../utils/filesystem.js";
import { successResult, errorResult, formatBytes } from "../utils/format.js";

export function registerExplorationTools(
  server: McpServer,
  _config: Config
): void {
  // get_disk_overview
  server.tool(
    "get_disk_overview",
    "Get APFS volume info and home directory space breakdown. Use this first to understand disk usage.",
    {},
    async () => {
      try {
        const disk = getDiskInfo();

        // Home directory breakdown
        const home = homedir();
        const { readdirSync } = await import("fs");
        const { execSync } = await import("child_process");
        const entries = readdirSync(home, { withFileTypes: true });

        const breakdown = entries
          .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
          .slice(0, 15)
          .map((entry) => {
            const fullPath = join(home, entry.name);
            try {
              const duOutput = execSync(
                `du -sk "${fullPath}" 2>/dev/null || echo "0\t${fullPath}"`,
                { encoding: "utf-8" }
              );
              const size = parseInt(duOutput.split("\t")[0]) * 1024;
              return { path: fullPath, size, formatted: formatBytes(size) };
            } catch {
              return { path: fullPath, size: 0, formatted: "0 B" };
            }
          })
          .sort((a, b) => b.size - a.size);

        return successResult({ disk, home_breakdown: breakdown });
      } catch (error) {
        return errorResult(error, "DISK_OVERVIEW_FAILED");
      }
    }
  );

  // list_directory
  server.tool(
    "list_directory",
    "List contents of a directory with file sizes and dates",
    {
      path: z.string().describe("Absolute path to the directory"),
      show_hidden: z
        .boolean()
        .optional()
        .default(false)
        .describe("Include hidden files (starting with .)"),
    },
    async ({ path, show_hidden }) => {
      try {
        const items = listDirectoryEntries(path, show_hidden);
        return successResult(items);
      } catch (error) {
        return errorResult(error, "LIST_DIRECTORY_FAILED");
      }
    }
  );

  // find_large_items
  server.tool(
    "find_large_items",
    "Find files and directories above a size threshold. Start with max_depth=3 for overview, then drill into large branches.",
    {
      path: z.string().describe("Path to search within"),
      min_size_mb: z
        .number()
        .optional()
        .default(10)
        .describe("Minimum size in MB (default: 10)"),
      max_depth: z
        .number()
        .optional()
        .describe(
          "Max directory depth. Start with 3 for overview, 5-8 for exploration."
        ),
      max_results: z
        .number()
        .optional()
        .default(20)
        .describe("Maximum results to return"),
    },
    async ({ path, min_size_mb, max_depth, max_results }) => {
      try {
        const items = findLargeItems(path, min_size_mb, max_depth, max_results);
        return successResult(items);
      } catch (error) {
        return errorResult(error, "FIND_LARGE_ITEMS_FAILED");
      }
    }
  );

  // get_item_info
  server.tool(
    "get_item_info",
    "Get detailed metadata about a file or directory (size, dates, type)",
    {
      path: z.string().describe("Path to the file or directory"),
    },
    async ({ path }) => {
      try {
        const info = getItemInfo(path);
        return successResult(info);
      } catch (error) {
        return errorResult(error, "GET_ITEM_INFO_FAILED");
      }
    }
  );

  // search_files
  server.tool(
    "search_files",
    "Search for files by name pattern using Spotlight. Find all instances of an app, package, or file type.",
    {
      query: z
        .string()
        .describe("Search query (e.g., 'node_modules', '*.mp4', 'Xcode')"),
      search_path: z
        .string()
        .optional()
        .describe("Directory to search within (defaults to entire system)"),
      max_results: z
        .number()
        .optional()
        .default(50)
        .describe("Maximum results to return"),
    },
    async ({ query, search_path, max_results }) => {
      try {
        const items = searchFiles(
          query,
          search_path ? expandPath(search_path) : undefined,
          max_results
        );
        return successResult({
          query,
          total_found: items.length,
          items,
        });
      } catch (error) {
        return errorResult(error, "SEARCH_FILES_FAILED");
      }
    }
  );
}
