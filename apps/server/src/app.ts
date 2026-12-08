import { existsSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type {
  KnowledgeService,
  RuntimeSettingsManager,
} from "@weft/core";
import { Hono, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { createMcpServer } from "./mcp.js";
import { type ApiMeta, createApiRouter } from "./routes/api.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export interface CreateAppOptions {
  service: KnowledgeService;
  settings?: RuntimeSettingsManager;
  apiToken?: string;
  webDistDir?: string;
  filesDir?: string;
  meta: ApiMeta | (() => ApiMeta);
}

export function createBearerAuthMiddleware(
  apiToken?: string,
): MiddlewareHandler {
  return async (c, next) => {
    if (!apiToken) {
      return next();
    }

    if (c.req.path === "/api/health") {
      return next();
    }

    const authHeader = c.req.header("Authorization") ?? "";
    const expected = `Bearer ${apiToken}`;
    if (authHeader !== expected) {
      return c.json(
        {
          error: "Unauthorized",
          hint: "Provide Authorization: Bearer <API_TOKEN>",
        },
        401,
      );
    }

    return next();
  };
}

export function createApp(options: CreateAppOptions): Hono {
  const app = new Hono();

  app.use(
    "*",
    cors({
      origin: "*",
      allowHeaders: [
        "Content-Type",
        "Authorization",
        "mcp-session-id",
        "mcp-protocol-version",
        "last-event-id",
      ],
      allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      exposeHeaders: ["mcp-session-id"],
    }),
  );

  app.onError((err, c) => {
    console.error("[server] Unhandled error:", err);
    const status =
      err instanceof Error && err.name === "ZodError" ? 400 : 500;
    return c.json(
      {
        error: err instanceof Error ? err.message : "Internal server error",
      },
      status,
    );
  });

  const authMiddleware = createBearerAuthMiddleware(options.apiToken);
  app.use("/mcp", authMiddleware);
  app.use("/api/*", authMiddleware);

  // Remote MCP endpoint (Streamable HTTP, stateless per request)
  app.all("/mcp", async (c) => {
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const mcpServer = createMcpServer(options.service);
    await mcpServer.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      await mcpServer.close().catch(() => undefined);
    }
  });

  const getMeta =
    typeof options.meta === "function" ? options.meta : () => options.meta as ApiMeta;

  // REST API for Web Dashboard, Bookmarklet & Mobile Shortcuts
  app.route(
    "/api",
    createApiRouter(options.service, getMeta, options.settings, options.filesDir),
  );

  // Optional static Web UI serving (for single-container Docker deployment)
  if (options.webDistDir && existsSync(options.webDistDir)) {
    const rootDir = resolve(options.webDistDir);
    const indexHtmlPath = join(rootDir, "index.html");

    app.get("*", (c) => {
      const reqPath = c.req.path === "/" ? "/index.html" : c.req.path;
      const candidate = resolve(rootDir, `.${reqPath}`);
      if (candidate.startsWith(rootDir) && existsSync(candidate)) {
        const mime =
          MIME_TYPES[extname(candidate)] ?? "application/octet-stream";
        const content = readFileSync(candidate);
        const headers: Record<string, string> = { "Content-Type": mime };
        if (reqPath === "/sw.js" || reqPath === "/manifest.webmanifest") {
          headers["Cache-Control"] = "no-cache";
        }
        return new Response(content, { headers });
      }

      if (existsSync(indexHtmlPath)) {
        return c.html(readFileSync(indexHtmlPath, "utf8"));
      }
      return c.text("Not Found", 404);
    });
  } else {
    app.get("/", (c) => {
      return c.json({
        name: "weft",
        endpoints: {
          mcp: "/mcp",
          api: "/api/health",
        },
      });
    });
  }

  return app;
}
