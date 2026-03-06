export interface Config {
  protectedPaths: string[];
  stagingFile: string;
  maxDepth: number;
  defaultMinSize: number;
}

export interface StagedItem {
  path: string;
  size: number;
  reason?: string;
  staged_at: string;
}

export interface StagedData {
  items: StagedItem[];
}

export interface DiskUsageEntry {
  path: string;
  size: number;
  type: "file" | "directory";
}

export interface ApplicationInfo {
  name: string;
  path: string;
  size: number | null;
  last_opened: string | null;
}

export interface PackageInfo {
  name: string;
  type: "formula" | "cask";
  version: string;
  source: string;
}

export interface ToolResult {
  content: Array<{
    type: "text";
    text: string;
  }>;
}
