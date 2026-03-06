const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const index = Math.min(i, UNITS.length - 1);
  const value = bytes / Math.pow(1024, index);
  return `${value.toFixed(index === 0 ? 0 : 1)} ${UNITS[index]}`;
}

export function toolResult(data: unknown): {
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function successResult(data: unknown) {
  return toolResult({ success: true, data });
}

export function errorResult(error: unknown, code: string) {
  return toolResult({
    success: false,
    error: error instanceof Error ? error.message : String(error),
    code,
  });
}
