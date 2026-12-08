import type {
  KnowledgeService,
  RuntimeSettingsManager,
} from "@weft/core";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";

function createMockService(): KnowledgeService {
  return {
    listItems: vi.fn().mockResolvedValue([]),
    listAllTags: vi.fn().mockResolvedValue([]),
    getGraphData: vi.fn().mockResolvedValue({ nodes: [], edges: [] }),
    reindexAllItems: vi.fn().mockResolvedValue({
      total: 2,
      reindexed: 2,
      failed: 0,
      provider: "jina",
      durationMs: 42,
    }),
  } as unknown as KnowledgeService;
}

function createMockSettings(): RuntimeSettingsManager {
  const masked = {
    embeddingProvider: "jina",
    embeddingModel: "jina-embeddings-v3",
    embeddingBaseUrl: "https://api.jina.ai/v1/embeddings",
    embeddingDimensions: 1024,
    hasEmbeddingApiKey: true,
    embeddingApiKeyPreview: "jina••••1234",
    rerankerProvider: "jina",
    rerankerModel: "jina-reranker-v2-base-multilingual",
    rerankerBaseUrl: "https://api.jina.ai/v1/rerank",
    hasRerankerApiKey: true,
    rerankerApiKeyPreview: "jina••••1234",
    hasGithubToken: false,
    githubTokenPreview: "",
    webReaderFallbackUrl: "https://r.jina.ai/",
    hasWebReaderApiKey: false,
    webReaderApiKeyPreview: "",
    activeEmbeddingProvider: "jina",
    activeRerankerProvider: "jina",
    llmProvider: "none",
    llmModel: "",
    llmBaseUrl: "",
    hasLlmApiKey: false,
    llmApiKeyPreview: "",
    autoEnrichOnInbox: true,
    activeLlmProvider: "none",
    updatedAt: null,
  };
  return {
    getMaskedSettings: vi.fn().mockReturnValue(masked),
    updateSettings: vi.fn().mockResolvedValue(masked),
    testEmbedding: vi.fn().mockResolvedValue({
      ok: true,
      provider: "jina",
      latencyMs: 120,
      detail: "1024차원 벡터 생성 성공",
    }),
    testRerank: vi.fn().mockResolvedValue({
      ok: true,
      provider: "jina",
      latencyMs: 95,
      detail: "리랭크 정상 응답",
    }),
    testLlm: vi.fn().mockResolvedValue({
      ok: true,
      provider: "gemini",
      latencyMs: 210,
      detail: "JSON 구조화 응답 정상",
    }),
  } as unknown as RuntimeSettingsManager;
}

describe("HTTP server auth, settings, and MCP routing", () => {
  it("allows /api/health without auth and protects /api/items, /api/settings, and /mcp", async () => {
    const app = createApp({
      service: createMockService(),
      settings: createMockSettings(),
      apiToken: "secret-token",
      meta: {
        embeddingProvider: "mock",
        embeddingModel: "deterministic-hash",
        rerankerProvider: "none",
        rerankerModel: "",
        llmProvider: "none",
        llmModel: "",
        autoEnrichOnInbox: true,
        readerFallbackEnabled: false,
        authEnabled: true,
      },
    });

    const healthRes = await app.request("/api/health");
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.ok).toBe(true);

    const unauthSettings = await app.request("/api/settings");
    expect(unauthSettings.status).toBe(401);

    const authSettings = await app.request("/api/settings", {
      headers: { Authorization: "Bearer secret-token" },
    });
    expect(authSettings.status).toBe(200);
    const settingsJson = await authSettings.json();
    expect(settingsJson.settings.embeddingProvider).toBe("jina");
    expect(settingsJson.settings.embeddingApiKeyPreview).toBe("jina••••1234");

    const testEmb = await app.request("/api/settings/test-embedding", {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ embeddingProvider: "jina" }),
    });
    expect(testEmb.status).toBe(200);
    expect((await testEmb.json()).ok).toBe(true);

    const unauthMcp = await app.request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(unauthMcp.status).toBe(401);
  });

  it("responds to MCP tools/list via Streamable HTTP when authenticated", async () => {
    const app = createApp({
      service: createMockService(),
      apiToken: "secret-token",
      meta: {
        embeddingProvider: "mock",
        embeddingModel: "deterministic-hash",
        rerankerProvider: "none",
        rerankerModel: "",
        llmProvider: "none",
        llmModel: "",
        autoEnrichOnInbox: true,
        readerFallbackEnabled: true,
        authEnabled: true,
      },
    });

    const res = await app.request("/mcp", {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const toolNames = body.result?.tools?.map((t) => t.name) ?? [];
    expect(toolNames).toContain("inspect_url");
    expect(toolNames).toContain("save_item");
    expect(toolNames).toContain("import_bibtex");
    expect(toolNames).toContain("search_items");
    expect(toolNames).toContain("suggest_pipeline");
  });

  it("supports stateful MCP initialize session, live GET SSE stream, and clean DELETE", async () => {
    const app = createApp({
      service: createMockService(),
      apiToken: "secret-token",
      meta: {
        embeddingProvider: "mock",
        embeddingModel: "deterministic-hash",
        rerankerProvider: "none",
        rerankerModel: "",
        llmProvider: "none",
        llmModel: "",
        autoEnrichOnInbox: true,
        readerFallbackEnabled: false,
        authEnabled: true,
      },
    });

    // GET /mcp without session returns 405 cleanly
    const noSessionGet = await app.request("/mcp", {
      method: "GET",
      headers: {
        Authorization: "Bearer secret-token",
        Accept: "text/event-stream",
      },
    });
    expect(noSessionGet.status).toBe(405);

    // Initialize session via POST /mcp
    const initRes = await app.request("/mcp", {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    });
    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get("mcp-session-id");
    expect(sessionId).toBeTruthy();

    // Open standalone SSE stream with session ID
    const sseRes = await app.request("/mcp", {
      method: "GET",
      headers: {
        Authorization: "Bearer secret-token",
        Accept: "text/event-stream",
        "mcp-session-id": sessionId!,
      },
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    await sseRes.body?.cancel();

    // Close session via DELETE /mcp
    const delRes = await app.request("/mcp", {
      method: "DELETE",
      headers: {
        Authorization: "Bearer secret-token",
        "mcp-session-id": sessionId!,
      },
    });
    expect(delRes.status).toBe(200);
  });
});
