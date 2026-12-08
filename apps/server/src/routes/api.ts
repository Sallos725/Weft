import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
} from "@weft/core";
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
  llmProvider: string;
  llmModel: string;
  autoEnrichOnInbox: boolean;
  readerFallbackEnabled: boolean;
  authEnabled: boolean;
}

const MAX_PDF_BYTES = 50 * 1024 * 1024;
const STRICT_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createApiRouter(
  service: KnowledgeService,
  getMeta: () => ApiMeta,
  settings?: RuntimeSettingsManager,
  filesDir = "./data/files",
): Hono {
  const api = new Hono();

  api.get("/health", (c) => {
    return c.json({
      ok: true,
      service: "weft",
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

  api.post("/settings/test-llm", async (c) => {
    if (!settings) {
      return c.json({ error: "Settings manager unavailable" }, 501);
    }
    const raw = await c.req.json().catch(() => ({}));
    const override =
      raw && Object.keys(raw).length > 0
        ? runtimeSettingsPatchSchema.parse(raw)
        : undefined;
    const result = await settings.testLlm(override);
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
    const backgroundEnrichQueued = service.enqueueBackgroundEnrich(item.id);
    return c.json({ item, backgroundEnrichQueued }, 201);
  });

  api.post("/items/inbox/enrich", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const limit = Math.min(Number((raw as { limit?: number }).limit) || 10, 30);
    const result = await service.enrichInboxBatch(limit);
    return c.json(result);
  });

  api.post("/items/bibtex", async (c) => {
    const body = z
      .object({
        bibtex: z.string().min(1),
        whyInteresting: z.string().default(""),
        tags: z.array(z.string()).default([]),
      })
      .parse(await c.req.json());

    const result = await service.importBibtex(body.bibtex, {
      whyInteresting: body.whyInteresting,
      tags: body.tags,
    });
    let queuedCount = 0;
    for (const item of result.imported) {
      if (service.enqueueBackgroundEnrich(item.id)) queuedCount++;
    }
    return c.json({ ...result, backgroundEnrichQueued: queuedCount > 0 }, 201);
  });

  api.post("/items/pdf", async (c) => {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "PDF 파일(file)을 업로드해주세요." }, 400);
    }
    if (file.size === 0) {
      return c.json({ error: "빈 파일입니다." }, 400);
    }
    if (file.size > MAX_PDF_BYTES) {
      return c.json({ error: "PDF 파일 크기는 최대 50MB까지 지원합니다." }, 413);
    }

    const buffer = new Uint8Array(await file.arrayBuffer());
    const header = Buffer.from(buffer.slice(0, 5)).toString("ascii");
    if (header !== "%PDF-" && !file.name.toLowerCase().endsWith(".pdf")) {
      return c.json({ error: "유효한 PDF 파일이 아닙니다." }, 400);
    }

    mkdirSync(filesDir, { recursive: true });
    const fileId = randomUUID();
    const storedPath = join(filesDir, `${fileId}.pdf`);
    writeFileSync(storedPath, buffer);

    const title = String(form.get("title") ?? "").trim() || undefined;
    const whyInteresting = String(form.get("whyInteresting") ?? "").trim();
    const rawTags = String(form.get("tags") ?? "");
    const tags = rawTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      const item = await service.saveUploadedPdf({
        fileId,
        fileName: file.name,
        fileSize: file.size,
        buffer,
        title,
        whyInteresting,
        tags,
      });
      const backgroundEnrichQueued = service.enqueueBackgroundEnrich(item.id);
      return c.json({ item, backgroundEnrichQueued }, 201);
    } catch (err) {
      try {
        unlinkSync(storedPath);
      } catch {
        // ignore cleanup errors
      }
      throw err;
    }
  });

  api.post("/items/:id/enrich", async (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const result = await service.enrichItem(id);
    return c.json(result);
  });

  api.get("/items/:id/bibtex", async (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const bibtex = await service.getItemBibtex(id);
    return c.json({ bibtex });
  });

  api.get("/files/:fileId", (c) => {
    const fileId = c.req.param("fileId");
    if (!STRICT_UUID.test(fileId)) {
      return c.json({ error: "Invalid file ID" }, 400);
    }
    const target = join(filesDir, `${fileId}.pdf`);
    if (!existsSync(target)) {
      return c.json({ error: "File not found" }, 404);
    }
    const bytes = readFileSync(target);
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${fileId}.pdf"`,
        "Cache-Control": "private, max-age=86400",
      },
    });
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
    const detail = await service.getItemDetail(id);
    const deleted = await service.deleteItem(id);
    if (!deleted) {
      return c.json({ error: "Item not found" }, 404);
    }
    const fileId = detail?.metadata.fileId;
    if (fileId && STRICT_UUID.test(fileId)) {
      const filePath = join(filesDir, `${fileId}.pdf`);
      if (existsSync(filePath)) {
        try {
          unlinkSync(filePath);
        } catch {
          // ignore cleanup failure
        }
      }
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
