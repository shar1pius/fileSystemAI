import { describe, it, expect } from "vitest";
import { formatBytes, successResult, errorResult } from "./format.js";

describe("formatBytes", () => {
  it("formats 0 bytes", () => {
    expect(formatBytes(0)).toBe("0 B");
  });

  it("formats bytes", () => {
    expect(formatBytes(500)).toBe("500 B");
  });

  it("formats kilobytes", () => {
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
  });

  it("formats megabytes", () => {
    expect(formatBytes(1048576)).toBe("1.0 MB");
    expect(formatBytes(10485760)).toBe("10.0 MB");
  });

  it("formats gigabytes", () => {
    expect(formatBytes(1073741824)).toBe("1.0 GB");
  });
});

describe("successResult", () => {
  it("wraps data in MCP tool result format", () => {
    const result = successResult({ foo: "bar" });
    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe("text");
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.success).toBe(true);
    expect(parsed.data.foo).toBe("bar");
  });
});

describe("errorResult", () => {
  it("wraps error in MCP tool result format", () => {
    const result = errorResult(new Error("test error"), "TEST_CODE");
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.success).toBe(false);
    expect(parsed.error).toBe("test error");
    expect(parsed.code).toBe("TEST_CODE");
  });

  it("handles string errors", () => {
    const result = errorResult("string error", "CODE");
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.error).toBe("string error");
  });
});
