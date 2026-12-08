import "dotenv/config";
import { serve } from "@hono/node-server";
import {
  createDb,
  createEmbeddingProvider,
  createRerankerProvider,
  KnowledgeService,
  loadCoreConfig,
  runMigrations,
  UrlIngestorRouter,
} from "@repo-subscriber/core";
import { createApp } from "./app.js";

async function main() {
  const coreConfig = loadCoreConfig();
  const port = Number.parseInt(process.env.PORT ?? "3456", 10);
  const host = process.env.HOST ?? "0.0.0.0";
  const apiToken = process.env.API_TOKEN || undefined;
  const webDistDir = process.env.WEB_DIST_DIR || undefined;

  if (!apiToken) {
    console.warn(
      "[server] API_TOKEN is not set. /mcp and /api/* are open without authentication (fine for local dev, set API_TOKEN in production).",
    );
  }

  const { db, pool } = createDb(coreConfig.databaseUrl);
  await runMigrations(pool, coreConfig.embeddingDimensions);

  const ingestor = new UrlIngestorRouter({
    githubToken: coreConfig.githubToken,
    webReaderFallbackUrl: coreConfig.webReaderFallbackUrl,
    webReaderApiKey: coreConfig.webReaderApiKey,
  });
  const embedding = createEmbeddingProvider(coreConfig);
  const reranker = createRerankerProvider(coreConfig);

  const service = new KnowledgeService({
    db,
    pool,
    ingestor,
    embedding,
    reranker,
  });

  const app = createApp({
    service,
    apiToken,
    webDistDir,
    meta: {
      embeddingProvider: embedding.name,
      rerankerProvider: reranker.name,
      readerFallbackEnabled: Boolean(coreConfig.webReaderFallbackUrl),
      authEnabled: Boolean(apiToken),
    },
  });

  const server = serve(
    {
      fetch: app.fetch,
      port,
      hostname: host,
    },
    (info) => {
      console.log(
        `[server] Repo Subscriber listening on http://${info.address}:${info.port}`,
      );
      console.log(
        `[server] MCP endpoint: http://${info.address}:${info.port}/mcp`,
      );
      console.log(
        `[server] Providers: embedding=${embedding.name}, reranker=${reranker.name}, readerFallback=${Boolean(coreConfig.webReaderFallbackUrl)}`,
      );
    },
  );

  const shutdown = async () => {
    console.log("[server] Shutting down...");
    server.close();
    await pool.end();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[server] Fatal startup error:", err);
  process.exit(1);
});
