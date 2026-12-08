import type { KnowledgeService } from "@repo-subscriber/core";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";

function createMockService(): KnowledgeService {
  return {
    listItems: vi.fn().mockResolvedValue([]),
    listAllTags: vi.fn().mockResolvedValue([]),
    getGraphData: vi.fn().mockResolvedValue({ nodes: [], edges: [] }),
  } as unknown as KnowledgeService;
}

describe("HTTP server auth and routing", () => {
  it("allows /api/health without auth and protects /api/items and /mcp", async () => {
    const app = createApp({
      service: createMockService(),
      apiToken: "secret-token",
      meta: {
        embeddingProvider: "mock",
        rerankerProvider: "none",
        readerFallbackEnabled: false,
        authEnabled: true,
      },
    });

    const healthRes = await app.request("/api/health");
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.ok).toBe(true);

    const unauthItems = await app.request("/api/items");
    expect(unauthItems.status).toBe(401);

    const authItems = await app.request("/api/items", {
      headers: { Authorization: "Bearer secret-token" },
    });
    expect(authItems.status).toBe(200);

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
        rerankerProvider: "none",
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
    expect(toolNames).toContain("search_items");
    expect(toolNames).toContain("suggest_pipeline");
  });
});
