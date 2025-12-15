import { McpStdioReader, jsonrpcError, jsonrpcResult, writeMcpMessage, type JsonRpcRequest } from "./jsonrpc.js";
import type { AuditLogger } from "../audit.js";

export type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: unknown) => Promise<McpToolResult>;
};

export type McpToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

function toToolList(tools: ToolDefinition[]) {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
  }));
}

export function createMcpServer(opts: {
  name: string;
  version: string;
  tools: ToolDefinition[];
  audit: AuditLogger;
}) {
  const toolByName = new Map(opts.tools.map((t) => [t.name, t]));
  let initialized = false;

  async function handle(req: JsonRpcRequest): Promise<unknown> {
    if (req.method === "initialize") {
      initialized = true;
      return {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: opts.name, version: opts.version },
      };
    }
    if (req.method === "ping") return {};
    if (req.method === "tools/list") {
      if (!initialized) throw new Error("Server not initialized");
      return { tools: toToolList(opts.tools) };
    }
    if (req.method === "tools/call") {
      if (!initialized) throw new Error("Server not initialized");
      const p = (req.params ?? {}) as { name?: unknown; arguments?: unknown };
      const name = typeof p.name === "string" ? p.name : null;
      if (!name) throw new Error("Missing tool name");
      const tool = toolByName.get(name);
      if (!tool) throw new Error(`Unknown tool: ${name}`);
      const args = p.arguments ?? {};
      return await tool.handler(args);
    }
    if (req.method === "notifications/initialized") return {};
    throw new Error(`Method not found: ${req.method}`);
  }

  async function runStdio() {
    const reader = new McpStdioReader();
    const write = (obj: unknown) => writeMcpMessage(obj);

    process.stdin.on("data", async (chunk: Buffer) => {
      const reqs = reader.push(chunk);
      for (const req of reqs) {
        if (req.id === undefined) {
          void handle(req).catch(() => {});
          continue;
        }
        try {
          const result = await handle(req);
          write(jsonrpcResult(req.id ?? null, result));
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          write(jsonrpcError(req.id ?? null, -32000, message));
        }
      }
    });

    process.stdin.resume();
    await new Promise<void>((resolve) => process.stdin.on("end", () => resolve()));
  }

  return { runStdio };
}
