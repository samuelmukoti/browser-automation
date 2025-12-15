export type JsonRpcId = string | number | null;

export type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: unknown;
};

export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string; data?: unknown } };

export function jsonrpcResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

export function jsonrpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message, data } };
}

function indexOfHeaderEnd(buf: Buffer): number {
  // \r\n\r\n
  return buf.indexOf(Buffer.from([13, 10, 13, 10]));
}

function parseHeaders(headerText: string): Record<string, string> {
  const lines = headerText.split("\r\n").filter(Boolean);
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    headers[key] = value;
  }
  return headers;
}

export class McpStdioReader {
  #buf = Buffer.alloc(0);
  #fallbackLineBuf = "";

  push(chunk: Buffer): JsonRpcRequest[] {
    this.#buf = Buffer.concat([this.#buf, chunk]);
    const out: JsonRpcRequest[] = [];

    for (;;) {
      const headerEnd = indexOfHeaderEnd(this.#buf);
      if (headerEnd < 0) break;

      const headerText = this.#buf.slice(0, headerEnd).toString("utf8");
      const headers = parseHeaders(headerText);
      const lenRaw = headers["content-length"];
      if (!lenRaw) throw new Error("Missing Content-Length header");
      const contentLength = Number(lenRaw);
      if (!Number.isFinite(contentLength) || contentLength < 0) throw new Error("Invalid Content-Length header");

      const bodyStart = headerEnd + 4;
      const bodyEnd = bodyStart + contentLength;
      if (this.#buf.length < bodyEnd) break;

      const body = this.#buf.slice(bodyStart, bodyEnd).toString("utf8");
      this.#buf = this.#buf.slice(bodyEnd);
      out.push(JSON.parse(body) as JsonRpcRequest);
    }

    // Back-compat fallback: if input is newline-delimited JSON, parse it too.
    if (this.#buf.length > 0 && this.#buf.indexOf(Buffer.from("Content-Length:", "utf8")) === -1) {
      this.#fallbackLineBuf += this.#buf.toString("utf8");
      this.#buf = Buffer.alloc(0);
      for (;;) {
        const idx = this.#fallbackLineBuf.indexOf("\n");
        if (idx < 0) break;
        const line = this.#fallbackLineBuf.slice(0, idx).trim();
        this.#fallbackLineBuf = this.#fallbackLineBuf.slice(idx + 1);
        if (!line) continue;
        out.push(JSON.parse(line) as JsonRpcRequest);
      }
    }

    return out;
  }
}

export function writeMcpMessage(obj: unknown) {
  const json = JSON.stringify(obj);
  const len = Buffer.byteLength(json, "utf8");
  process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
}
