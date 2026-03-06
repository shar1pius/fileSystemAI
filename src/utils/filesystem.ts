import { readdirSync, statSync } from "fs";
import { join } from "path";
import { execSync } from "child_process";
import { expandPath } from "../config/index.js";
import type { DiskUsageEntry } from "../types/index.js";

export interface DirectoryEntry {
  name: string;
  type: "file" | "directory";
  size: number | null;
  modified: string | null;
  accessed: string | null;
}

export function listDirectoryEntries(
  dirPath: string,
  showHidden: boolean
): DirectoryEntry[] {
  const expanded = expandPath(dirPath);
  const entries = readdirSync(expanded, { withFileTypes: true });

  return entries
    .filter((entry) => showHidden || !entry.name.startsWith("."))
    .map((entry) => {
      const fullPath = join(expanded, entry.name);
      try {
        const stats = statSync(fullPath);
        return {
          name: entry.name,
          type: entry.isDirectory() ? ("directory" as const) : ("file" as const),
          size: entry.isFile() ? stats.size : null,
          modified: stats.mtime.toISOString(),
          accessed: stats.atime.toISOString(),
        };
      } catch {
        return {
          name: entry.name,
          type: entry.isDirectory() ? ("directory" as const) : ("file" as const),
          size: null,
          modified: null,
          accessed: null,
        };
      }
    });
}

export function findLargeItems(
  searchPath: string,
  minSizeMb: number,
  maxDepth?: number,
  maxResults: number = 20
): DiskUsageEntry[] {
  const expanded = expandPath(searchPath);

  // Find large files
  const fileCmd = `timeout 30 find "${expanded}" -type f -size +${minSizeMb}M 2>/dev/null || true`;
  const fileOutput = execSync(fileCmd, {
    encoding: "utf-8",
    maxBuffer: 10 * 1024 * 1024,
  });

  const files: DiskUsageEntry[] = [];
  for (const filePath of fileOutput.trim().split("\n").filter(Boolean).slice(0, maxResults * 2)) {
    try {
      const stats = statSync(filePath);
      files.push({ path: filePath, size: stats.size, type: "file" });
    } catch {
      // skip inaccessible files
    }
  }

  // Find large directories using du
  const minSizeKb = minSizeMb * 1024;
  const depthFlag = maxDepth !== undefined ? `-d ${maxDepth}` : "-a";
  const dirCmd = `du ${depthFlag} -k "${expanded}" 2>/dev/null | awk '$1 > ${minSizeKb}' | sort -rn | head -${maxResults * 2}`;
  const dirOutput = execSync(dirCmd, {
    encoding: "utf-8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: 60000,
  });

  const dirs: DiskUsageEntry[] = [];
  for (const line of dirOutput.trim().split("\n").filter(Boolean)) {
    const parts = line.split("\t");
    if (parts.length === 2) {
      const size = parseInt(parts[0]) * 1024;
      const itemPath = parts[1];
      try {
        const stats = statSync(itemPath);
        if (stats.isDirectory()) {
          dirs.push({ path: itemPath, size, type: "directory" });
        }
      } catch {
        // skip inaccessible
      }
    }
  }

  // Filter out parent directories that have children in results
  const leafDirs = dirs.filter((dir) => {
    return !dirs.some(
      (other) => other !== dir && other.path.startsWith(dir.path + "/")
    );
  });

  return [...files, ...leafDirs]
    .sort((a, b) => b.size - a.size)
    .slice(0, maxResults);
}

export function getItemInfo(itemPath: string): {
  path: string;
  type: "file" | "directory";
  size: number;
  modified: string;
  accessed: string;
  created: string;
} {
  const expanded = expandPath(itemPath);
  const stats = statSync(expanded);
  const isDirectory = stats.isDirectory();

  let size = stats.size;
  if (isDirectory) {
    const duOutput = execSync(`du -sk "${expanded}" 2>/dev/null`, {
      encoding: "utf-8",
    });
    size = parseInt(duOutput.split("\t")[0]) * 1024;
  }

  return {
    path: expanded,
    type: isDirectory ? "directory" : "file",
    size,
    modified: stats.mtime.toISOString(),
    accessed: stats.atime.toISOString(),
    created: stats.birthtime.toISOString(),
  };
}

export function searchFiles(
  query: string,
  searchPath?: string,
  maxResults: number = 50
): Array<{
  path: string;
  type: "file" | "directory" | "unknown";
  size: number;
  modified?: string;
}> {
  // Use mdfind (Spotlight) for fast searching on macOS
  let results: string[];
  try {
    const cmd = searchPath
      ? `mdfind -onlyin "${expandPath(searchPath)}" -name "${query}"`
      : `mdfind -name "${query}"`;
    const output = execSync(cmd, {
      encoding: "utf-8",
      maxBuffer: 10 * 1024 * 1024,
    });
    results = output.trim().split("\n").filter(Boolean);
  } catch {
    // Fallback to find
    const startPath = searchPath
      ? expandPath(searchPath)
      : process.env.HOME || "/";
    const output = execSync(
      `find "${startPath}" -iname "*${query}*" 2>/dev/null | head -${maxResults * 2}`,
      { encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 }
    );
    results = output.trim().split("\n").filter(Boolean);
  }

  return results.slice(0, maxResults).map((filePath) => {
    try {
      const stats = statSync(filePath);
      return {
        path: filePath,
        type: stats.isDirectory()
          ? ("directory" as const)
          : ("file" as const),
        size: stats.size,
        modified: stats.mtime.toISOString(),
      };
    } catch {
      return { path: filePath, type: "unknown" as const, size: 0 };
    }
  });
}
