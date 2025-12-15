import { createMcpServer } from "./mcp/server.js";
import { createOrchestratorTools } from "./tools/index.js";
import { createAuditLogger } from "./audit.js";
import { loadConfig } from "./config.js";
import { createHITL } from "./hitl.js";
import { createSafety } from "./safety.js";

const config = loadConfig(process.env);
const audit = createAuditLogger(config);
const hitl = createHITL();
const safety = createSafety(config);

const server = createMcpServer({
  name: "hybrid-browser-automation-mcp",
  version: "0.1.0",
  tools: createOrchestratorTools({ config, audit, hitl, safety }),
  audit,
});

await server.runStdio();

