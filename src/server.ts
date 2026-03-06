import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Config } from "./types/index.js";
import { registerExplorationTools } from "./tools/exploration.js";
import { registerDiscoveryTools } from "./tools/discovery.js";
import { registerStagingTools } from "./tools/staging.js";

export function createServer(config: Config): McpServer {
  const server = new McpServer({
    name: "filesystemai",
    version: "0.1.0",
    description:
      "AI-powered macOS disk analyzer. Workflow: 1) get_disk_overview for overview 2) Explore with list_directory, find_large_items, search_files 3) Discover with list_applications, analyze_caches 4) Stage items for deletion 5) User runs 'filesystemai delete' manually. AI never deletes files.",
  });

  registerExplorationTools(server, config);
  registerDiscoveryTools(server, config);
  registerStagingTools(server, config);

  return server;
}
