import "dotenv/config";
import { serve } from "@hono/node-server";
import {
  createDb,
  KnowledgeService,
  loadCoreConfig,
  runMigrations,
  RuntimeSettingsManager,
} from "@weft/core";
import { createApp } from "./app.js";

async function main() {
  const coreConfig = loadCoreConfig();
  const port = Number.parseInt(process.env.PORT ?? "3456", 10);
  const host = process.env.HOST ?? "0.0.0.0";
  const apiToken = process.env.API_TOKEN || undefined;
  const webDistDir = process.env.WEB_DIST_DIR || undefined;
  const filesDir = process.env.FILES_DIR || "./data/files";

  if (!apiToken) {
    console.warn(
      "[server] API_TOKEN is not set. /mcp and /api/* are open without authentication (fine for local dev, set API_TOKEN in production).",
    );
  }

  const { db, pool } = createDb(coreConfig.databaseUrl);
  await runMigrations(pool, coreConfig.embeddingDimensions);

  const settingsManager = new RuntimeSettingsManager(db, coreConfig);
  await settingsManager.loadFromDb();

  const service = new KnowledgeService({
    db,
    pool,
    ingestor: () => settingsManager.getIngestor(),
    embedding: () => settingsManager.getEmbeddingProvider(),
    reranker: () => settingsManager.getRerankerProvider(),
    llm: () => settingsManager.getLlmProvider(),
    autoEnrichEnabled: () => settingsManager.isAutoEnrichEnabled(),
  });

  const app = createApp({
    service,
    settings: settingsManager,
    apiToken,
    webDistDir,
    filesDir,
    meta: () => {
      const s = settingsManager.getMaskedSettings();
      return {
        embeddingProvider: s.activeEmbeddingProvider,
        embeddingModel: s.embeddingModel,
        rerankerProvider: s.activeRerankerProvider,
        rerankerModel: s.rerankerModel,
        llmProvider: s.activeLlmProvider,
        llmModel: s.llmModel,
        autoEnrichOnInbox: s.autoEnrichOnInbox,
        readerFallbackEnabled: Boolean(s.webReaderFallbackUrl),
        authEnabled: Boolean(apiToken),
      };
    },
  });

  const server = serve(
    {
      fetch: app.fetch,
      port,
      hostname: host,
    },
    (info) => {
      const s = settingsManager.getMaskedSettings();
      console.log(
        `[weft] Listening on http://${info.address}:${info.port}`,
      );
      console.log(
        `[server] MCP endpoint: http://${info.address}:${info.port}/mcp`,
      );
      console.log(
        `[server] Providers: embedding=${s.activeEmbeddingProvider} (${s.embeddingModel}), reranker=${s.activeRerankerProvider} (${s.rerankerModel || "off"}), llm=${s.activeLlmProvider} (${s.llmModel || "off"}, auto=${s.autoEnrichOnInbox}), readerFallback=${Boolean(s.webReaderFallbackUrl)}`,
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
