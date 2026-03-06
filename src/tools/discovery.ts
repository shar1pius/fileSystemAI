import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execSync } from "child_process";
import { existsSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { homedir } from "os";
import type { Config, ApplicationInfo, PackageInfo } from "../types/index.js";
import { expandPath } from "../config/index.js";
import { getSpotlightLastOpened } from "../utils/macos.js";
import { successResult, errorResult, formatBytes } from "../utils/format.js";

export function registerDiscoveryTools(
  server: McpServer,
  _config: Config
): void {
  // list_applications
  server.tool(
    "list_applications",
    "List installed macOS applications with size and Spotlight last-opened date",
    {},
    async () => {
      try {
        const apps: ApplicationInfo[] = [];
        const appDirs = [
          "/Applications",
          join(homedir(), "Applications"),
        ];

        for (const dir of appDirs) {
          if (!existsSync(dir)) continue;

          const entries = readdirSync(dir).filter((name) =>
            name.endsWith(".app")
          );

          for (const name of entries) {
            const appPath = join(dir, name);
            try {
              const duOutput = execSync(`du -sk "${appPath}" 2>/dev/null`, {
                encoding: "utf-8",
              });
              const size = parseInt(duOutput.split("\t")[0]) * 1024;
              const lastOpened = getSpotlightLastOpened(appPath);

              apps.push({
                name: name.replace(".app", ""),
                path: appPath,
                size,
                last_opened: lastOpened,
              });
            } catch {
              apps.push({
                name: name.replace(".app", ""),
                path: appPath,
                size: null,
                last_opened: null,
              });
            }
          }
        }

        apps.sort((a, b) => (b.size || 0) - (a.size || 0));

        return successResult(apps);
      } catch (error) {
        return errorResult(error, "LIST_APPLICATIONS_FAILED");
      }
    }
  );

  // list_packages
  server.tool(
    "list_packages",
    "List installed Homebrew formulas and casks",
    {
      include_casks: z
        .boolean()
        .optional()
        .default(true)
        .describe("Include Homebrew casks"),
    },
    async ({ include_casks }) => {
      try {
        const packages: PackageInfo[] = [];

        // Check if Homebrew is available
        try {
          execSync("which brew", { encoding: "utf-8" });
        } catch {
          return errorResult(
            "Homebrew not installed",
            "NO_PACKAGE_MANAGER"
          );
        }

        // Get formulas
        const formulaOutput = execSync(
          "brew list --formula --versions 2>/dev/null",
          { encoding: "utf-8" }
        );
        for (const line of formulaOutput.trim().split("\n")) {
          if (!line) continue;
          const parts = line.split(" ");
          packages.push({
            name: parts[0],
            type: "formula",
            version: parts.slice(1).join(" "),
            source: "homebrew",
          });
        }

        // Get casks
        if (include_casks) {
          try {
            const caskOutput = execSync(
              "brew list --cask --versions 2>/dev/null",
              { encoding: "utf-8" }
            );
            for (const line of caskOutput.trim().split("\n")) {
              if (!line) continue;
              const parts = line.split(" ");
              packages.push({
                name: parts[0],
                type: "cask",
                version: parts.slice(1).join(" "),
                source: "homebrew",
              });
            }
          } catch {
            // No casks
          }
        }

        return successResult(packages);
      } catch (error) {
        return errorResult(error, "LIST_PACKAGES_FAILED");
      }
    }
  );

  // list_docker_resources
  server.tool(
    "list_docker_resources",
    "List Docker images, containers, and volumes with sizes",
    {
      resource_type: z
        .enum(["images", "containers", "volumes", "all"])
        .optional()
        .default("all")
        .describe("Type of Docker resources to list"),
    },
    async ({ resource_type }) => {
      try {
        // Check Docker availability
        try {
          execSync("docker info 2>/dev/null", { encoding: "utf-8" });
        } catch {
          return errorResult(
            "Docker is not running or not installed",
            "DOCKER_NOT_AVAILABLE"
          );
        }

        const result: Record<string, unknown> = {};

        if (resource_type === "all" || resource_type === "images") {
          const output = execSync(
            'docker images --format "{{.ID}}|{{.Repository}}|{{.Tag}}|{{.Size}}|{{.CreatedAt}}"',
            { encoding: "utf-8" }
          );
          result.images = output
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((line) => {
              const [id, repository, tag, size, created] = line.split("|");
              return { id, repository, tag, size, created };
            });
        }

        if (resource_type === "all" || resource_type === "containers") {
          const output = execSync(
            'docker ps -a --format "{{.ID}}|{{.Names}}|{{.Image}}|{{.Status}}|{{.Size}}"',
            { encoding: "utf-8" }
          );
          result.containers = output
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((line) => {
              const [id, name, image, status, size] = line.split("|");
              return { id, name, image, status, size };
            });
        }

        if (resource_type === "all" || resource_type === "volumes") {
          const output = execSync(
            'docker volume ls --format "{{.Name}}|{{.Driver}}"',
            { encoding: "utf-8" }
          );
          result.volumes = output
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((line) => {
              const [name, driver] = line.split("|");
              return { name, driver };
            });
        }

        return successResult(result);
      } catch (error) {
        return errorResult(error, "LIST_DOCKER_FAILED");
      }
    }
  );

  // analyze_caches
  server.tool(
    "analyze_caches",
    "Analyze known macOS cache directories and report sizes. Covers browser caches, Xcode, npm/npx, pip, cargo, bun, uv, prisma, Homebrew, and more.",
    {},
    async () => {
      try {
        const home = homedir();
        const cachePaths = [
          // macOS system caches
          { name: "User Caches", path: join(home, "Library/Caches") },
          { name: "User Logs", path: join(home, "Library/Logs") },
          { name: "Trash", path: join(home, ".Trash") },
          // Xcode / Apple dev
          {
            name: "Xcode DerivedData",
            path: join(home, "Library/Developer/Xcode/DerivedData"),
          },
          {
            name: "Xcode Archives",
            path: join(home, "Library/Developer/Xcode/Archives"),
          },
          {
            name: "Xcode iOS DeviceSupport",
            path: join(home, "Library/Developer/Xcode/iOS DeviceSupport"),
          },
          {
            name: "CoreSimulator Devices",
            path: join(
              home,
              "Library/Developer/CoreSimulator/Devices"
            ),
          },
          // JavaScript / Node
          { name: "npm cache", path: join(home, ".npm") },
          { name: "npx cache", path: join(home, ".npm/_npx") },
          { name: "Yarn cache", path: join(home, ".yarn/cache") },
          { name: "pnpm store", path: join(home, ".pnpm-store") },
          { name: "Bun install cache", path: join(home, ".bun/install/cache") },
          // Python
          { name: "pip cache", path: join(home, "Library/Caches/pip") },
          { name: "uv cache", path: join(home, ".cache/uv") },
          { name: "uv Python installs", path: join(home, ".local/share/uv") },
          // Rust
          { name: "Cargo registry", path: join(home, ".cargo/registry") },
          { name: "Cargo git", path: join(home, ".cargo/git") },
          // Other dev tools
          { name: "Prisma engines", path: join(home, ".cache/prisma") },
          { name: "pre-commit cache", path: join(home, ".cache/pre-commit") },
          {
            name: "Homebrew cache",
            path: join(home, "Library/Caches/Homebrew"),
          },
          {
            name: "CocoaPods cache",
            path: join(home, "Library/Caches/CocoaPods"),
          },
          // Docker
          { name: "Docker data", path: join(home, "Library/Containers/com.docker.docker") },
          // Browsers
          {
            name: "Brave cache",
            path: join(home, "Library/Caches/BraveSoftware"),
          },
          {
            name: "Chrome cache",
            path: join(
              home,
              "Library/Application Support/Google/Chrome/Default/Cache"
            ),
          },
          {
            name: "Google Updater cache",
            path: join(
              home,
              "Library/Application Support/Google/GoogleUpdater/crx_cache"
            ),
          },
          {
            name: "Safari cache",
            path: join(home, "Library/Caches/com.apple.Safari"),
          },
          // Apps
          {
            name: "Spotify cache",
            path: join(
              home,
              "Library/Application Support/Spotify/PersistentCache"
            ),
          },
          {
            name: "Slack cache",
            path: join(
              home,
              "Library/Application Support/Slack/Cache"
            ),
          },
        ];

        const results = cachePaths
          .filter((entry) => existsSync(entry.path))
          .map((entry) => {
            try {
              const duOutput = execSync(
                `du -sk "${entry.path}" 2>/dev/null`,
                { encoding: "utf-8" }
              );
              const size = parseInt(duOutput.split("\t")[0]) * 1024;
              return {
                name: entry.name,
                path: entry.path,
                size,
                formatted: formatBytes(size),
              };
            } catch {
              return {
                name: entry.name,
                path: entry.path,
                size: 0,
                formatted: "0 B",
              };
            }
          })
          .sort((a, b) => b.size - a.size);

        const totalSize = results.reduce((sum, r) => sum + r.size, 0);

        return successResult({
          caches: results,
          total_size: totalSize,
          total_formatted: formatBytes(totalSize),
        });
      } catch (error) {
        return errorResult(error, "ANALYZE_CACHES_FAILED");
      }
    }
  );

  // find_build_artifacts
  server.tool(
    "find_build_artifacts",
    "Find build output directories (dist, build, .next, .turbo, target, __pycache__, .pyc) across project directories. These are safe to remove and will be rebuilt.",
    {
      path: z
        .string()
        .optional()
        .describe("Root directory to scan (defaults to ~/code)"),
      max_depth: z
        .number()
        .optional()
        .default(5)
        .describe("Max directory depth to search"),
    },
    async ({ path, max_depth }) => {
      try {
        const home = homedir();
        const searchPath = path ? expandPath(path) : join(home, "code");

        const artifactNames = [
          "dist",
          "build",
          ".next",
          ".turbo",
          "target",
          "__pycache__",
          ".parcel-cache",
          ".cache",
          ".tsbuildinfo",
        ];

        const nameFlags = artifactNames
          .map((n) => `-name "${n}"`)
          .join(" -o ");
        const cmd = `find "${searchPath}" -maxdepth ${max_depth} -type d \\( ${nameFlags} \\) 2>/dev/null`;
        const output = execSync(cmd, {
          encoding: "utf-8",
          maxBuffer: 10 * 1024 * 1024,
          timeout: 30000,
        });

        const items: Array<{
          name: string;
          path: string;
          size: number;
          formatted: string;
        }> = [];

        for (const dir of output.trim().split("\n").filter(Boolean)) {
          try {
            const duOutput = execSync(`du -sk "${dir}" 2>/dev/null`, {
              encoding: "utf-8",
            });
            const size = parseInt(duOutput.split("\t")[0]) * 1024;
            if (size > 0) {
              const dirName = dir.split("/").pop() || dir;
              items.push({
                name: dirName,
                path: dir,
                size,
                formatted: formatBytes(size),
              });
            }
          } catch {
            // skip inaccessible
          }
        }

        items.sort((a, b) => b.size - a.size);
        const totalSize = items.reduce((sum, i) => sum + i.size, 0);

        return successResult({
          artifacts: items,
          total_count: items.length,
          total_size: totalSize,
          total_formatted: formatBytes(totalSize),
        });
      } catch (error) {
        return errorResult(error, "FIND_BUILD_ARTIFACTS_FAILED");
      }
    }
  );

  // find_node_modules
  server.tool(
    "find_node_modules",
    "Find all node_modules directories across projects with sizes. These can be safely removed and restored with npm/yarn/pnpm install.",
    {
      path: z
        .string()
        .optional()
        .describe("Root directory to scan (defaults to ~/code)"),
      max_depth: z
        .number()
        .optional()
        .default(4)
        .describe("Max directory depth to search"),
    },
    async ({ path, max_depth }) => {
      try {
        const home = homedir();
        const searchPath = path ? expandPath(path) : join(home, "code");

        const cmd = `find "${searchPath}" -maxdepth ${max_depth} -type d -name "node_modules" 2>/dev/null`;
        const output = execSync(cmd, {
          encoding: "utf-8",
          maxBuffer: 10 * 1024 * 1024,
          timeout: 30000,
        });

        const items: Array<{
          path: string;
          project: string;
          size: number;
          formatted: string;
        }> = [];

        for (const dir of output.trim().split("\n").filter(Boolean)) {
          try {
            const duOutput = execSync(`du -sk "${dir}" 2>/dev/null`, {
              encoding: "utf-8",
              timeout: 15000,
            });
            const size = parseInt(duOutput.split("\t")[0]) * 1024;
            // Derive project name from parent directory
            const projectPath = dir.replace(/\/node_modules$/, "");
            const projectName = projectPath.split("/").pop() || projectPath;
            items.push({
              path: dir,
              project: projectName,
              size,
              formatted: formatBytes(size),
            });
          } catch {
            // skip inaccessible
          }
        }

        items.sort((a, b) => b.size - a.size);
        const totalSize = items.reduce((sum, i) => sum + i.size, 0);

        return successResult({
          node_modules: items,
          total_count: items.length,
          total_size: totalSize,
          total_formatted: formatBytes(totalSize),
        });
      } catch (error) {
        return errorResult(error, "FIND_NODE_MODULES_FAILED");
      }
    }
  );

  // find_duplicates (Phase 2 stub)
  server.tool(
    "find_duplicates",
    "Find duplicate files in a directory (Phase 2 - coming soon)",
    {
      path: z.string().describe("Directory to scan for duplicates"),
      min_size_mb: z
        .number()
        .optional()
        .default(1)
        .describe("Minimum file size in MB to consider"),
    },
    async () => {
      return successResult({
        message:
          "Duplicate detection is planned for Phase 2. For now, use find_large_items and search_files to identify potential duplicates manually.",
        status: "not_implemented",
      });
    }
  );
}
