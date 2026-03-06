# CLAUDE.md - fileSystemAI

## Quick Start

```bash
npm install          # Install dependencies
npm run build        # Compile TypeScript
npm run dev          # Run with tsx (development)
npm start            # Run compiled version
npm test             # Run tests with vitest
npm run lint         # ESLint check
npm run format       # Prettier format
```

## Project Structure

```
src/
  index.ts              # Entry point - loads config, creates server, connects stdio transport
  server.ts             # MCP server setup - registers all tool categories
  cli.ts                # CLI for `filesystemai delete` command
  config/index.ts       # Config loading, isProtectedPath(), expandPath()
  tools/exploration.ts  # 5 tools: disk overview, list dir, find large, item info, search
  tools/discovery.ts    # 7 tools: apps, packages, docker, caches, build artifacts, node_modules, duplicates
  tools/staging.ts      # 3 tools: stage, unstage, get staged
  utils/macos.ts        # macOS command wrappers (diskutil, mdls, mdfind, osascript)
  utils/filesystem.ts   # Filesystem operations (list, find, info, search)
  utils/format.ts       # Byte formatting, output formatting
  types/index.ts        # All type definitions
```

## Development Conventions

- **TypeScript strict mode** — no `any`, no implicit returns
- **Tool names:** snake_case (e.g., `get_disk_overview`, `list_directory`)
- **Tool schemas:** Zod (MCP SDK natively supports Zod)
- **Module system:** ESM throughout (`import`/`export`, no `require`)
- **Error handling:** Tools return `{ isError: true, content: [...] }` on failure, never throw

## Security Rules

- **NEVER implement file/directory deletion in tool handlers** — this is architecturally enforced
- Tool handlers can only read, analyze, and stage items
- Deletion happens exclusively through `src/cli.ts` with explicit user confirmation
- Always check `isProtectedPath()` before staging any path
- Protected paths are defined in config (defaults: /System, /Library, ~/.ssh, ~/.gnupg, ~/.config)

## Git Conventions

- Conventional commits: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`
- Keep commits focused and atomic

## MCP Integration

### Claude Desktop (`~/Library/Application Support/Claude/claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "filesystemai": {
      "command": "node",
      "args": ["/Users/shar1mac/code/setup/fileSystemAI/dist/index.js"]
    }
  }
}
```

### Claude CLI (`~/.claude/settings.json`)
```json
{
  "mcpServers": {
    "filesystemai": {
      "command": "node",
      "args": ["/Users/shar1mac/code/setup/fileSystemAI/dist/index.js"]
    }
  }
}
```

## Related Resources

- `dump/unix-disk-mcp/` — Reference MCP server implementation
- `dump/parallel-disk-usage/` — Algorithm reference for parallel disk scanning
- `/Users/shar1mac/code/setup/macOpti/` — Existing Mac optimization scripts, ncdu JSON exports for test data
