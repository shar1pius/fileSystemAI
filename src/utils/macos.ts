import { execSync } from "child_process";

export function getDiskInfo(): {
  volumes: Array<{
    filesystem: string;
    total_bytes: number;
    used_bytes: number;
    available_bytes: number;
    percent_used: number;
    mounted_on: string;
  }>;
  apfs_container: {
    total_bytes: number;
    used_bytes: number;
    available_bytes: number;
    percent_used: number;
  } | null;
} {
  const dfOutput = execSync(
    'df -k | awk \'$9=="/" || $9=="/System/Volumes/Data" || $9~/^\\/Volumes\\// {print}\'',
    { encoding: "utf-8" }
  );

  const volumes = dfOutput
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const parts = line.trim().split(/\s+/);
      const totalBytes = parseInt(parts[1]) * 1024 || 0;
      const usedBytes = parseInt(parts[2]) * 1024 || 0;
      const availableBytes = parseInt(parts[3]) * 1024 || 0;
      const percentUsed = totalBytes
        ? Math.round((usedBytes / totalBytes) * 100)
        : 0;
      return {
        filesystem: parts[0],
        total_bytes: totalBytes,
        used_bytes: usedBytes,
        available_bytes: availableBytes,
        percent_used: percentUsed,
        mounted_on: parts[8],
      };
    });

  let apfs_container: {
    total_bytes: number;
    used_bytes: number;
    available_bytes: number;
    percent_used: number;
  } | null = null;

  try {
    const diskutilOutput = execSync(
      "diskutil info / | grep -E 'Container Total Space|Container Free Space'",
      { encoding: "utf-8" }
    );
    const lines = diskutilOutput.trim().split("\n");
    const totalLine = lines[0]?.split(":")[1]?.trim() || "";
    const freeLine = lines[1]?.split(":")[1]?.trim() || "";

    const totalMatch = totalLine.match(/\((\d+) Bytes\)/);
    const freeMatch = freeLine.match(/\((\d+) Bytes\)/);

    if (totalMatch && freeMatch) {
      const total = parseInt(totalMatch[1]);
      const free = parseInt(freeMatch[1]);
      const used = total - free;
      apfs_container = {
        total_bytes: total,
        used_bytes: used,
        available_bytes: free,
        percent_used: Math.round((used / total) * 100),
      };
    }
  } catch {
    // diskutil may not have APFS info
  }

  return { volumes, apfs_container };
}

export function getSpotlightLastOpened(filePath: string): string | null {
  try {
    const output = execSync(
      `mdls -name kMDItemLastUsedDate -raw "${filePath}" 2>/dev/null`,
      { encoding: "utf-8" }
    );
    if (output && !output.includes("null")) {
      return new Date(output.trim()).toISOString();
    }
  } catch {
    // Spotlight metadata not available
  }
  return null;
}

export function searchSpotlight(
  query: string,
  searchPath?: string
): string[] {
  try {
    const cmd = searchPath
      ? `mdfind -onlyin "${searchPath}" -name "${query}"`
      : `mdfind -name "${query}"`;
    const output = execSync(cmd, {
      encoding: "utf-8",
      maxBuffer: 10 * 1024 * 1024,
    });
    return output.trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

export function moveToTrash(filePath: string): void {
  const escaped = filePath.replace(/"/g, '\\"');
  execSync(
    `osascript -e 'tell application "Finder" to delete POSIX file "${escaped}"'`,
    { encoding: "utf-8" }
  );
}
