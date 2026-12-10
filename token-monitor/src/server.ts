import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { collectTokenReport, type TokenReport } from "./collector.ts";

const APP_URI = "ui://token-monitor/app.html";
const APP_MIME_TYPE = "text/html;profile=mcp-app";
const HERE = dirname(fileURLToPath(import.meta.url));
const APP_HTML_PATH = resolve(HERE, "..", "dist", "app.html");

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function summarizeReportText(report: TokenReport): string {
  const label = report.days === 0 ? "Todo período" : report.days === 1 ? "Hoje" : `Últimos ${report.days}d`;
  const t = report.totals;
  const cm = report.contextMode;
  const cmLine =
    cm.status === "ok"
      ? `context-mode economizou ~${formatCompact(cm.savedTokensEst)} tokens (${cm.reductionPct}%, ${cm.totalCalls} chamadas).`
      : "context-mode sem chamadas registradas ainda.";
  return (
    `Token Monitor (${label}): ${formatCompact(t.totalTokens)} tokens totais ` +
    `(input novo: ${formatCompact(t.inputTokens)}, cache hit: ${t.cacheHitPct}%, output: ${formatCompact(t.outputTokens)}, ` +
    `${t.callsCount} chamadas). ${cmLine}`
  );
}

function parseDaysArg(args: unknown): number {
  if (!args || typeof args !== "object") return 7;
  const raw = (args as Record<string, unknown>).days;
  if (raw === undefined || raw === null) return 7;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 7;
  return Math.floor(num);
}

function readAppHtml(): string {
  if (!existsSync(APP_HTML_PATH)) {
    throw new Error(`Missing built UI HTML at ${APP_HTML_PATH}. Run "bun run build" first.`);
  }
  return readFileSync(APP_HTML_PATH, "utf8");
}

const server = new Server(
  {
    name: "token-monitor",
    version: "0.1.0",
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  },
);

server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    {
      uri: APP_URI,
      name: "Token Monitor",
      description: "Interactive Antigravity token usage & context-mode savings dashboard.",
      mimeType: APP_MIME_TYPE,
      _meta: {
        ui: { prefersBorder: false },
      },
    },
  ],
}));

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  if (request.params.uri !== APP_URI) {
    throw new Error(`Unknown resource: ${request.params.uri}`);
  }
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME_TYPE,
        text: readAppHtml(),
        _meta: {
          ui: { prefersBorder: false },
        },
      },
    ],
  };
});

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "open_token_monitor",
      title: "Token Monitor",
      description:
        "Abre o painel Token Monitor no painel lateral direito com métricas reais de tokens, taxa de cache hit, sessões pesadas, overhead de plugins e economia do context-mode.",
      inputSchema: {
        type: "object",
        properties: {
          days: {
            type: "number",
            description: "Janela em dias (1 = hoje, 7 = últimos 7 dias, 30 = últimos 30 dias, 0 = tudo). Padrão: 7.",
          },
        },
      },
      _meta: {
        ui: { resourceUri: APP_URI },
        "com.google.antigravity/ui": {
          entrypoints: [{ type: "aux_pane", title: "Token Monitor" }],
        },
      },
    },
    {
      name: "get_token_stats",
      title: "Get Token Stats (App Only)",
      description: "App-only refresh tool that collects Antigravity token metrics and context-mode savings directly without involving the model.",
      inputSchema: {
        type: "object",
        properties: {
          days: {
            type: "number",
            description: "Period in days (1 = today, 7 = 7d, 30 = 30d, 0 = all time). Defaults to 7.",
          },
        },
      },
      _meta: {
        ui: { visibility: ["app"] },
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  if (name !== "open_token_monitor" && name !== "get_token_stats") {
    throw new Error(`Unknown tool: ${name}`);
  }

  const days = parseDaysArg(args);
  const report = collectTokenReport({ days });

  return {
    content: [
      {
        type: "text",
        text: name === "open_token_monitor" ? summarizeReportText(report) : "ok",
      },
    ],
    structuredContent: report as unknown as Record<string, unknown>,
  };
});

const transport = new StdioServerTransport();
await server.connect(transport);
