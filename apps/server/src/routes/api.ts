import {
  ITEM_KINDS,
  ITEM_STATUSES,
  type ItemKind,
  type ItemStatus,
  type KnowledgeService,
  RELATION_TYPES,
  type RuntimeSettingsManager,
  runtimeSettingsPatchSchema,
  saveItemInputSchema,
  searchItemsInputSchema,
  updateItemInputSchema,
} from "@repo-subscriber/core";
import { Hono } from "hono";
import { z } from "zod";

const quickInboxSchema = z.object({
  url: z.string().optional(),
  title: z.string().optional(),
  kind: z.enum(ITEM_KINDS).optional(),
  whyInteresting: z.string().default(""),
  highlight: z.string().optional(),
  notes: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

const relationBodySchema = z.object({
  source: z.string().min(1),
  target: z.string().min(1),
  relationType: z.enum(RELATION_TYPES),
  reason: z.string().default(""),
  confidence: z.number().min(0).max(1).default(0.9),
});

export interface ApiMeta {
  embeddingProvider: string;
  embeddingModel: string;
  rerankerProvider: string;
  rerankerModel: string;
  readerFallbackEnabled: boolean;
  authEnabled: boolean;
}

export function createApiRouter(
  service: KnowledgeService,
  getMeta: () => ApiMeta,
  settings?: RuntimeSettingsManager,
): Hono {
  const api = new Hono();

  api.get("/health", (c) => {
    return c.json({
      ok: true,
      service: "repo-subscriber",
      ...getMeta(),
    });
  });

  // Runtime Settings & Live Tests
  api.get("/settings", (c) => {
    if (!settings) {
      return c.json({ error: "Settings manager unavailable" }, 501);
    }
    return c.json({ settings: settings.getMaskedSettings() });
  });

  api.patch("/settings", async (c) => {
    if (!settings) {
      return c.json({ error: "Settings manager unavailable" }, 501);
    }
    const patch = runtimeSettingsPatchSchema.parse(await c.req.json());
    const updated = await settings.updateSettings(patch);
    return c.json({ settings: updated });
  });

  api.post("/settings/test-embedding", async (c) => {
    if (!settings) {
      return c.json({ error: "Settings manager unavailable" }, 501);
    }
    const raw = await c.req.json().catch(() => ({}));
    const override =
      raw && Object.keys(raw).length > 0
        ? runtimeSettingsPatchSchema.parse(raw)
        : undefined;
    const result = await settings.testEmbedding(override);
    return c.json(result);
  });

  api.post("/settings/test-rerank", async (c) => {
    if (!settings) {
      return c.json({ error: "Settings manager unavailable" }, 501);
    }
    const raw = await c.req.json().catch(() => ({}));
    const override =
      raw && Object.keys(raw).length > 0
        ? runtimeSettingsPatchSchema.parse(raw)
        : undefined;
    const result = await settings.testRerank(override);
    return c.json(result);
  });

  api.post("/settings/reindex", async (c) => {
    const result = await service.reindexAllItems();
    return c.json(result);
  });

  // Knowledge Items
  api.get("/items", async (c) => {
    const rawKind = c.req.query("kind");
    const kind =
      rawKind && (ITEM_KINDS as readonly string[]).includes(rawKind)
        ? (rawKind as ItemKind)
        : undefined;
    const rawStatus = c.req.query("status");
    const status =
      rawStatus && (ITEM_STATUSES as readonly string[]).includes(rawStatus)
        ? (rawStatus as ItemStatus)
        : undefined;
    const tag = c.req.query("tag") || undefined;
    const limitParam = c.req.query("limit");
    const limit = limitParam ? Math.min(Number(limitParam) || 100, 300) : 100;

    const items = await service.listItems({ kind, status, tag, limit });
    return c.json({ items });
  });

  api.post("/items/inbox", async (c) => {
    const body = quickInboxSchema.parse(await c.req.json());
    if (!body.url && !body.title && !body.notes && !body.whyInteresting) {
      return c.json(
        { error: "Provide at least a url, title, or note content" },
        400,
      );
    }
    const item = await service.quickAddInbox(body);
    return c.json({ item }, 201);
  });

  api.post("/items", async (c) => {
    const body = saveItemInputSchema.parse(await c.req.json());
    const result = await service.saveItem(body, "user");
    return c.json(result, 201);
  });

  api.get("/items/:id", async (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const item = await service.getItemDetail(id);
    if (!item) {
      return c.json({ error: "Item not found" }, 404);
    }
    return c.json({ item });
  });

  api.patch("/items/:id", async (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const raw = (await c.req.json()) as Record<string, unknown>;
    const parsed = updateItemInputSchema.parse({
      ...raw,
      idOrKey: id,
    });
    const item = await service.updateItem(parsed, "user");
    return c.json({ item });
  });

  api.delete("/items/:id", async (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const deleted = await service.deleteItem(id);
    if (!deleted) {
      return c.json({ error: "Item not found" }, 404);
    }
    return c.json({ deleted: true });
  });

  api.post("/search", async (c) => {
    const body = searchItemsInputSchema.parse(await c.req.json());
    const results = await service.searchItems(body);
    return c.json({ results });
  });

  api.post("/pipeline/suggest", async (c) => {
    const body = z
      .object({ goalOrItem: z.string().min(1) })
      .parse(await c.req.json());
    const suggestion = await service.suggestPipeline(body.goalOrItem);
    return c.json(suggestion);
  });

  api.get("/graph", async (c) => {
    const graph = await service.getGraphData();
    return c.json(graph);
  });

  api.post("/relations", async (c) => {
    const body = relationBodySchema.parse(await c.req.json());
    const relation = await service.upsertRelation({
      ...body,
      createdBy: "user",
    });
    return c.json({ relation }, 201);
  });

  api.delete("/relations/:id", async (c) => {
    const deleted = await service.deleteRelation(c.req.param("id"));
    if (!deleted) {
      return c.json({ error: "Relation not found" }, 404);
    }
    return c.json({ deleted: true });
  });

  api.get("/tags", async (c) => {
    const tags = await service.listAllTags();
    return c.json({ tags });
  });

  return api;
}
