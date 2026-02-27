# fileSystemAI

## Vision

AI-powered macOS disk analyzer that helps users understand and optimize their disk usage. Built as an MCP (Model Context Protocol) server communicating over stdio, giving Claude filesystem analysis capabilities while enforcing a strict security model.

**Core principle:** AI suggests, human confirms. The AI never executes deletions — it analyzes, recommends, and stages items, but a human must explicitly confirm any destructive action through a separate CLI command.

## Architecture

### Tool Categories

1. **Exploration** — Navigate and understand the filesystem
   - `get_disk_overview` - APFS volume info via diskutil/df
   - `list_directory` - Directory listing with sizes and dates
   - `find_large_items` - Recursive large file finder
   - `get_item_info` - Detailed file/directory metadata
   - `search_files` - Pattern-based file search

2. **Discovery** — Find optimization opportunities
   - `list_applications` - Installed apps with Spotlight last-opened dates
   - `list_packages` - Homebrew formulas and casks
   - `list_docker_resources` - Docker images, containers, volumes
   - `analyze_caches` - Known cache directories with sizes
   - `find_duplicates` - Duplicate file detection (Phase 2)

3. **Staging** — Queue items for deletion (no actual deletion)
   - `stage_for_deletion` - Add item to deletion queue with reason
   - `unstage` - Remove item from queue
   - `get_staged` - List all staged items with total estimated savings

4. **Deletion** — Human-only CLI command
   - `filesystemai delete` - Read staged.json, require typed "CONFIRM", move to Trash

### Security Model

- Tool handlers NEVER execute deletions — architecturally enforced
- Protected paths are configurable and checked before any staging
- Deletion requires a separate CLI invocation with explicit confirmation
- Items are moved to Trash (recoverable), never permanently deleted
- Config file specifies protected paths that cannot be staged

## Tech Stack

- **Language:** TypeScript (strict mode)
- **Runtime:** Node.js >= 20
- **Protocol:** MCP over stdio via `@modelcontextprotocol/sdk`
- **Validation:** Zod schemas for all tool inputs
- **Module system:** ESM (`"type": "module"`)
- **macOS APIs:** diskutil, df, mdls, mdfind, osascript (AppleScript for Trash)

## Roadmap

### Phase 1: Disk Analyzer (current)
- Filesystem exploration tools
- Application and package discovery
- Cache analysis
- Staging workflow with CLI deletion

### Phase 2: Intelligence
- Duplicate file detection
- Usage pattern analysis
- Smart categorization of space usage
- Snapshot comparison (track changes over time)

### Phase 3: Broader OS Optimization
- Memory analysis
- Startup item management
- System preferences optimization
- Broader macOS health checks

## Prior Art

- **unix-disk-mcp** — TypeScript MCP server for disk cleanup (primary architecture reference)
- **parallel-disk-usage (pdu)** — Rust parallel disk usage tool (algorithm inspiration)
- **macOpti/** — Neighboring project with existing Mac optimization scripts and ncdu exports
