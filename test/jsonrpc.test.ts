import { describe, expect, test } from "bun:test";
import { McpStdioReader } from "../src/mcp/jsonrpc.js";

describe("McpStdioReader", () => {
  test("parses Content-Length framed messages", () => {
    const r = new McpStdioReader();
    const msg = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
    const framed = Buffer.from(`Content-Length: ${Buffer.byteLength(msg, "utf8")}\r\n\r\n${msg}`, "utf8");
    const reqs = r.push(framed);
    expect(reqs.length).toBe(1);
    expect(reqs[0]?.method).toBe("ping");
  });

  test("fallback parses newline-delimited json", () => {
    const r = new McpStdioReader();
    const reqs1 = r.push(Buffer.from('{"jsonrpc":"2.0","id":1,"method":"ping"}\n', "utf8"));
    expect(reqs1.length).toBe(1);
    expect(reqs1[0]?.method).toBe("ping");
  });
});
