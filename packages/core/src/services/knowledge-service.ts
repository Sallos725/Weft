import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { Database } from "../db/client.js";
import { itemRelations, items, itemTags, tags } from "../db/schema.js";
import { classifyUrl, type UrlIngestorRouter } from "../ingestors/router.js";
import { generateBibtex, parseBibtex } from "../papers/bibtex.js";
import { extractPdfInfo } from "../papers/pdf.js";
import type { EmbeddingProvider } from "../providers/embedding.js";
import { extractJsonObject, type LlmProvider } from "../providers/llm.js";
import type { RerankerProvider } from "../providers/rerank.js";
import {
  buildEmbeddingTexts,
  fuseWithRrf,
  serializeForRerank,
} from "../search/rrf.js";
import {
  type GraphData,
  type InspectUrlResult,
  type ItemDetail,
  type ItemKind,
  type ItemMetadata,
  type ItemRelationView,
  type ItemStatus,
  type ItemSummary,
  type PipelineStep,
  type PipelineSuggestion,
  RELATION_TYPES,
  type RelationInput,
  type RelationType,
  type SaveItemInput,
  saveItemInputSchema,
  type SearchItemsInput,
  searchItemsInputSchema,
  type SearchResultItem,
  type UpdateItemInput,
  updateItemInputSchema,
} from "../types.js";
import { z } from "zod";

const llmEnrichmentSchema = z.object({
  summary: z.string().default(""),
  keyFeatures: z.array(z.string()).default([]),
  techStack: z.array(z.string()).default([]),
  inputs: z.array(z.string()).default([]),
  outputs: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  integrationIdeas: z.string().default(""),
  relations: z
    .array(
      z.object({
        targetItem: z.string().min(1),
        relationType: z.enum(RELATION_TYPES),
        reason: z.string().default(""),
        direction: z.enum(["outgoing", "incoming"]).default("outgoing"),
        confidence: z.number().min(0).max(1).default(0.8),
      }),
    )
    .default([]),
});

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(",")}]`;
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/^#/, "");
}

function computeTokenOverlap(a: string[], b: string[]): {
  matchedA: string[];
  matchedB: string[];
  score: number;
} {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .split(/[\s/_-]+/)
      .filter((t) => t.length >= 2);
  const matchedA: string[] = [];
  const matchedB: string[] = [];

  for (const outItem of a) {
    const outTokens = new Set(norm(outItem));
    for (const inItem of b) {
      const inTokens = norm(inItem);
      const hasOverlap =
        outItem.toLowerCase() === inItem.toLowerCase() ||
        inTokens.some((tok) => outTokens.has(tok));
      if (hasOverlap) {
        if (!matchedA.includes(outItem)) matchedA.push(outItem);
        if (!matchedB.includes(inItem)) matchedB.push(inItem);
      }
    }
  }

  const denom = Math.max(a.length, b.length, 1);
  return {
    matchedA,
    matchedB,
    score: matchedA.length / denom,
  };
}

export interface KnowledgeServiceDeps {
  db: Database;
  pool: Pool;
  ingestor: UrlIngestorRouter | (() => UrlIngestorRouter);
  embedding: EmbeddingProvider | (() => EmbeddingProvider);
  reranker: RerankerProvider | (() => RerankerProvider);
  llm?: LlmProvider | null | (() => LlmProvider | null);
  autoEnrichEnabled?: () => boolean;
}

export class KnowledgeService {
  private readonly db: Database;
  private readonly pool: Pool;
  private readonly getIngestor: () => UrlIngestorRouter;
  private readonly getEmbedding: () => EmbeddingProvider;
  private readonly getReranker: () => RerankerProvider;
  private readonly getLlm: () => LlmProvider | null;
  private readonly getAutoEnrichEnabled: () => boolean;
  private readonly enrichQueue: string[] = [];
  private readonly enrichPending = new Set<string>();
  private enrichRunning = 0;

  constructor(deps: KnowledgeServiceDeps) {
    this.db = deps.db;
    this.pool = deps.pool;
    this.getIngestor =
      typeof deps.ingestor === "function"
        ? deps.ingestor
        : () => deps.ingestor as UrlIngestorRouter;
    this.getEmbedding =
      typeof deps.embedding === "function"
        ? deps.embedding
        : () => deps.embedding as EmbeddingProvider;
    this.getReranker =
      typeof deps.reranker === "function"
        ? deps.reranker
        : () => deps.reranker as RerankerProvider;
    this.getLlm =
      typeof deps.llm === "function"
        ? deps.llm
        : () => (deps.llm ?? null) as LlmProvider | null;
    this.getAutoEnrichEnabled =
      deps.autoEnrichEnabled ?? (() => this.getLlm() !== null);
  }

  private get ingestor(): UrlIngestorRouter {
    return this.getIngestor();
  }

  private get embedding(): EmbeddingProvider {
    return this.getEmbedding();
  }

  private get reranker(): RerankerProvider {
    return this.getReranker();
  }

  private get llm(): LlmProvider | null {
    return this.getLlm();
  }

  enqueueBackgroundEnrich(itemId: string): boolean {
    if (!this.getAutoEnrichEnabled() || !this.llm) {
      return false;
    }
    if (this.enrichPending.has(itemId)) {
      return true;
    }
    this.enrichPending.add(itemId);
    this.enrichQueue.push(itemId);
    this.drainEnrichQueue();
    return true;
  }

  private drainEnrichQueue(): void {
    const MAX_CONCURRENCY = 2;
    while (this.enrichRunning < MAX_CONCURRENCY && this.enrichQueue.length > 0) {
      const nextId = this.enrichQueue.shift()!;
      this.enrichRunning++;
      this.enrichItem(nextId)
        .then((res) => {
          console.log(
            `[weft:enrich] Enriched "${res.item.title}" (+${res.linkedRelations} relations)`,
          );
        })
        .catch((err) => {
          console.warn(
            `[weft:enrich] Background enrichment failed for ${nextId}:`,
            err instanceof Error ? err.message : err,
          );
        })
        .finally(() => {
          this.enrichRunning--;
          this.enrichPending.delete(nextId);
          this.drainEnrichQueue();
        });
    }
  }

  private async resolveItemRow(idOrKey: string) {
    const trimmed = idOrKey.trim();
    if (isUuid(trimmed)) {
      const rows = await this.db
        .select()
        .from(items)
        .where(eq(items.id, trimmed))
        .limit(1);
      return rows[0] ?? null;
    }

    // Try exact canonical_key match first
    const byKey = await this.db
      .select()
      .from(items)
      .where(sql`lower(${items.canonicalKey}) = lower(${trimmed})`)
      .limit(1);
    if (byKey[0]) return byKey[0];

    // Try classifying URL or owner/repo slug to canonical_key
    try {
      const classified = classifyUrl(trimmed);
      const byClassified = await this.db
        .select()
        .from(items)
        .where(sql`lower(${items.canonicalKey}) = lower(${classified.canonicalKey})`)
        .limit(1);
      if (byClassified[0]) return byClassified[0];
    } catch {
      // Fall through to title match
    }

    const byTitle = await this.db
      .select()
      .from(items)
      .where(sql`lower(${items.title}) = lower(${trimmed})`)
      .limit(1);
    return byTitle[0] ?? null;
  }

  private async fetchTagsByItemIds(
    itemIds: string[],
  ): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (itemIds.length === 0) return map;

    const rows = await this.db
      .select({
        itemId: itemTags.itemId,
        tagName: tags.name,
      })
      .from(itemTags)
      .innerJoin(tags, eq(itemTags.tagId, tags.id))
      .where(inArray(itemTags.itemId, itemIds));

    for (const row of rows) {
      const list = map.get(row.itemId) ?? [];
      list.push(row.tagName);
      map.set(row.itemId, list);
    }
    return map;
  }

  private mapRowToSummary(
    row: typeof items.$inferSelect,
    tagList: string[],
  ): ItemSummary {
    return {
      id: row.id,
      canonicalKey: row.canonicalKey,
      kind: row.kind as ItemKind,
      title: row.title,
      url: row.url,
      description: row.description,
      metadata: row.metadata ?? {},
      status: row.status as ItemStatus,
      summary: row.summary,
      keyFeatures: row.keyFeatures ?? [],
      techStack: row.techStack ?? [],
      inputs: row.inputs ?? [],
      outputs: row.outputs ?? [],
      requirements: row.requirements ?? {},
      whyInteresting: row.whyInteresting,
      integrationIdeas: row.integrationIdeas,
      notes: row.notes,
      tags: tagList.sort(),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async syncTags(itemId: string, rawTags: string[]): Promise<void> {
    const uniqueTags = Array.from(
      new Set(rawTags.map(normalizeTag).filter(Boolean)),
    );

    await this.db.delete(itemTags).where(eq(itemTags.itemId, itemId));
    if (uniqueTags.length === 0) return;

    await this.db
      .insert(tags)
      .values(uniqueTags.map((name) => ({ name })))
      .onConflictDoNothing({ target: tags.name });

    const tagRows = await this.db
      .select()
      .from(tags)
      .where(inArray(tags.name, uniqueTags));

    if (tagRows.length > 0) {
      await this.db
        .insert(itemTags)
        .values(tagRows.map((t) => ({ itemId, tagId: t.id })))
        .onConflictDoNothing();
    }
  }

  private async applyRelations(
    itemId: string,
    relations: RelationInput[],
    createdBy: "ai" | "user" = "ai",
  ): Promise<{ linked: number; skippedTargets: string[] }> {
    let linked = 0;
    const skippedTargets: string[] = [];

    for (const rel of relations) {
      const target = await this.resolveItemRow(rel.targetItem);
      if (!target || target.id === itemId) {
        skippedTargets.push(rel.targetItem);
        continue;
      }

      const sourceItemId = rel.direction === "incoming" ? target.id : itemId;
      const targetItemId = rel.direction === "incoming" ? itemId : target.id;

      await this.db
        .insert(itemRelations)
        .values({
          sourceItemId,
          targetItemId,
          relationType: rel.relationType,
          reason: rel.reason,
          confidence: rel.confidence,
          createdBy,
        })
        .onConflictDoUpdate({
          target: [
            itemRelations.sourceItemId,
            itemRelations.targetItemId,
            itemRelations.relationType,
          ],
          set: {
            reason: rel.reason,
            confidence: rel.confidence,
            createdBy,
          },
        });
      linked++;
    }

    return { linked, skippedTargets };
  }

  async inspectUrl(urlOrSlug: string): Promise<InspectUrlResult> {
    const snapshot = await this.ingestor.ingest(urlOrSlug);
    const existingItem = await this.getItemDetail(snapshot.canonicalKey);

    const probeQuery = [
      snapshot.title,
      snapshot.description,
      snapshot.suggestedTags.join(" "),
      snapshot.contentSnapshot.slice(0, 700),
    ]
      .filter(Boolean)
      .join(" ");

    let relatedCandidates: InspectUrlResult["relatedCandidates"] = [];
    if (probeQuery.trim()) {
      const searchResults = await this.searchItems({
        query: probeQuery,
        topK: 8,
        useRerank: false,
      });

      relatedCandidates = searchResults
        .filter(
          (entry) =>
            entry.item.canonicalKey.toLowerCase() !==
            snapshot.canonicalKey.toLowerCase(),
        )
        .slice(0, 6)
        .map((entry) => ({
          id: entry.item.id,
          canonicalKey: entry.item.canonicalKey,
          kind: entry.item.kind,
          title: entry.item.title,
          summary: entry.item.summary || entry.item.description,
          inputs: entry.item.inputs,
          outputs: entry.item.outputs,
          whyInteresting: entry.item.whyInteresting,
          score: Number(entry.score.toFixed(4)),
        }));
    }

    return {
      snapshot,
      existingItem,
      relatedCandidates,
    };
  }

  async saveItem(
    rawInput: SaveItemInput,
    createdBy: "ai" | "user" = "ai",
  ): Promise<{
    item: ItemDetail;
    linkedRelations: number;
    skippedRelationTargets: string[];
  }> {
    const input = saveItemInputSchema.parse(rawInput);

    // Note without URL
    const isNoteWithoutUrl = !input.url && (input.kind === "note" || !input.kind);
    if (isNoteWithoutUrl && !input.title && !input.summary && !input.notes) {
      throw new Error("A note requires at least a title, summary, or notes");
    }

    let existing = input.canonicalKey
      ? await this.resolveItemRow(input.canonicalKey)
      : input.url
        ? await this.resolveItemRow(input.url)
        : null;

    let ingested = null;
    if (input.url && (input.refreshSource || !existing)) {
      try {
        ingested = await this.ingestor.ingest(input.url);
        if (!existing) {
          existing = await this.resolveItemRow(ingested.canonicalKey);
        }
      } catch (err) {
        if (!existing && !input.title) {
          throw err;
        }
        console.warn(
          `[saveItem] Source ingest skipped for ${input.url}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }

    const classified = input.url ? classifyUrl(input.url) : null;
    const canonicalKey =
      input.canonicalKey ??
      ingested?.canonicalKey ??
      existing?.canonicalKey ??
      classified?.canonicalKey ??
      `note:${randomUUID()}`;

    const kind: ItemKind =
      input.kind ??
      ingested?.kind ??
      (existing?.kind as ItemKind | undefined) ??
      (input.url ? classified?.kind ?? "bookmark" : "note");

    const title =
      input.title ||
      ingested?.title ||
      existing?.title ||
      classified?.githubFullName ||
      input.url ||
      "Untitled Note";

    const url = ingested?.url ?? existing?.url ?? classified?.canonicalUrl ?? null;
    const description = ingested?.description ?? existing?.description ?? "";
    const contentSnapshot =
      input.contentSnapshot ??
      ingested?.contentSnapshot ??
      existing?.contentSnapshot ??
      "";

    const mergedMetadata: ItemMetadata = {
      ...(existing?.metadata ?? {}),
      ...(ingested?.metadata ?? {}),
    };
    if (input.highlights && input.highlights.length > 0) {
      const prevHighlights = mergedMetadata.highlights ?? [];
      mergedMetadata.highlights = Array.from(
        new Set([...prevHighlights, ...input.highlights]),
      );
    }

    const mergedTags =
      input.tags.length > 0
        ? input.tags
        : existing
          ? (await this.fetchTagsByItemIds([existing.id])).get(existing.id) ?? []
          : ingested?.suggestedTags ?? [];

    const texts = buildEmbeddingTexts({
      kind,
      title,
      url,
      description,
      summary: input.summary || existing?.summary || "",
      keyFeatures: input.keyFeatures,
      techStack: input.techStack,
      contentSnapshot,
      whyInteresting: input.whyInteresting,
      integrationIdeas: input.integrationIdeas,
      notes: input.notes,
      highlights: mergedMetadata.highlights,
      tags: mergedTags,
      inputs: input.inputs,
      outputs: input.outputs,
    });

    const [factEmbedding, contextEmbedding, ioEmbedding] =
      await this.embedding.embedBatch(
        [texts.factText, texts.contextText, texts.ioText],
        "document",
      );

    const now = new Date();
    const [saved] = await this.db
      .insert(items)
      .values({
        canonicalKey,
        kind,
        title,
        url,
        description,
        contentSnapshot,
        metadata: mergedMetadata,
        status: input.status,
        summary: input.summary,
        keyFeatures: input.keyFeatures,
        techStack: input.techStack,
        inputs: input.inputs,
        outputs: input.outputs,
        requirements: input.requirements ?? {},
        whyInteresting: input.whyInteresting,
        integrationIdeas: input.integrationIdeas,
        notes: input.notes,
        factEmbedding,
        contextEmbedding,
        ioEmbedding,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: items.canonicalKey,
        set: {
          kind,
          title,
          url,
          description,
          contentSnapshot,
          metadata: mergedMetadata,
          status: input.status,
          summary: input.summary,
          keyFeatures: input.keyFeatures,
          techStack: input.techStack,
          inputs: input.inputs,
          outputs: input.outputs,
          requirements: input.requirements ?? {},
          whyInteresting: input.whyInteresting,
          integrationIdeas: input.integrationIdeas,
          notes: input.notes,
          factEmbedding,
          contextEmbedding,
          ioEmbedding,
          updatedAt: now,
        },
      })
      .returning();

    await this.syncTags(saved.id, mergedTags);
    const { linked, skippedTargets } = await this.applyRelations(
      saved.id,
      input.relations,
      createdBy,
    );

    const detail = await this.getItemDetail(saved.id);
    if (!detail) {
      throw new Error(`Failed to reload saved item ${canonicalKey}`);
    }

    return {
      item: detail,
      linkedRelations: linked,
      skippedRelationTargets: skippedTargets,
    };
  }

  async quickAddInbox(payload: {
    url?: string;
    title?: string;
    whyInteresting?: string;
    highlight?: string;
    notes?: string;
    kind?: ItemKind;
    tags?: string[];
  }): Promise<ItemDetail> {
    const result = await this.saveItem(
      {
        url: payload.url || undefined,
        title: payload.title || undefined,
        kind: payload.kind,
        status: "inbox",
        summary: "",
        keyFeatures: [],
        techStack: [],
        inputs: [],
        outputs: [],
        whyInteresting: payload.whyInteresting ?? "",
        integrationIdeas: "",
        notes: payload.notes ?? "",
        highlights: payload.highlight ? [payload.highlight] : undefined,
        tags: payload.tags ?? [],
        relations: [],
        refreshSource: Boolean(payload.url),
      },
      "user",
    );
    return result.item;
  }

  async updateItem(
    rawInput: UpdateItemInput,
    actor: "ai" | "user" = "ai",
  ): Promise<ItemDetail> {
    const input = updateItemInputSchema.parse(rawInput);
    const existing = await this.resolveItemRow(input.idOrKey);
    if (!existing) {
      throw new Error(`Item not found: "${input.idOrKey}"`);
    }

    const currentTags =
      (await this.fetchTagsByItemIds([existing.id])).get(existing.id) ?? [];

    let ingested = null;
    if (input.refreshSource && existing.url) {
      ingested = await this.ingestor.ingest(existing.url);
    }

    const nextKind =
      input.kind ?? ingested?.kind ?? (existing.kind as ItemKind);
    const nextTitle = input.title ?? ingested?.title ?? existing.title;
    const nextStatus = input.status ?? (existing.status as ItemStatus);
    const nextSummary = input.summary ?? existing.summary;
    const nextFeatures = input.keyFeatures ?? existing.keyFeatures ?? [];
    const nextStack = input.techStack ?? existing.techStack ?? [];
    const nextInputs = input.inputs ?? existing.inputs ?? [];
    const nextOutputs = input.outputs ?? existing.outputs ?? [];
    const nextRequirements = input.requirements ?? existing.requirements ?? {};
    const nextWhy = input.whyInteresting ?? existing.whyInteresting;
    const nextIdeas = input.integrationIdeas ?? existing.integrationIdeas;
    const nextNotes = input.notes ?? existing.notes;
    const nextTags = input.tags ?? currentTags;

    const description = ingested?.description ?? existing.description;
    const contentSnapshot =
      ingested?.contentSnapshot ?? existing.contentSnapshot;
    const nextMetadata: ItemMetadata = {
      ...(existing.metadata ?? {}),
      ...(ingested?.metadata ?? {}),
    };
    if (input.highlights !== undefined) {
      nextMetadata.highlights = input.highlights;
    }

    const texts = buildEmbeddingTexts({
      kind: nextKind,
      title: nextTitle,
      url: existing.url,
      description,
      summary: nextSummary,
      keyFeatures: nextFeatures,
      techStack: nextStack,
      contentSnapshot,
      whyInteresting: nextWhy,
      integrationIdeas: nextIdeas,
      notes: nextNotes,
      highlights: nextMetadata.highlights,
      tags: nextTags,
      inputs: nextInputs,
      outputs: nextOutputs,
    });

    const [factEmbedding, contextEmbedding, ioEmbedding] =
      await this.embedding.embedBatch(
        [texts.factText, texts.contextText, texts.ioText],
        "document",
      );

    await this.db
      .update(items)
      .set({
        kind: nextKind,
        title: nextTitle,
        description,
        contentSnapshot,
        metadata: nextMetadata,
        status: nextStatus,
        summary: nextSummary,
        keyFeatures: nextFeatures,
        techStack: nextStack,
        inputs: nextInputs,
        outputs: nextOutputs,
        requirements: nextRequirements,
        whyInteresting: nextWhy,
        integrationIdeas: nextIdeas,
        notes: nextNotes,
        factEmbedding,
        contextEmbedding,
        ioEmbedding,
        updatedAt: new Date(),
      })
      .where(eq(items.id, existing.id));

    if (input.tags !== undefined) {
      await this.syncTags(existing.id, input.tags);
    }

    if (input.addRelations && input.addRelations.length > 0) {
      await this.applyRelations(existing.id, input.addRelations, actor);
    }

    const detail = await this.getItemDetail(existing.id);
    if (!detail) {
      throw new Error(`Failed to reload item ${existing.canonicalKey}`);
    }
    return detail;
  }

  async deleteItem(idOrKey: string): Promise<boolean> {
    const existing = await this.resolveItemRow(idOrKey);
    if (!existing) return false;
    await this.db.delete(items).where(eq(items.id, existing.id));
    return true;
  }

  async listItems(filters?: {
    kind?: ItemKind;
    status?: ItemStatus;
    tag?: string;
    limit?: number;
  }): Promise<ItemSummary[]> {
    const limit = filters?.limit ?? 100;
    const conditions = [];
    if (filters?.kind) conditions.push(eq(items.kind, filters.kind));
    if (filters?.status) conditions.push(eq(items.status, filters.status));

    let rows = await this.db
      .select()
      .from(items)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(items.updatedAt))
      .limit(limit);

    const tagMap = await this.fetchTagsByItemIds(rows.map((r) => r.id));

    if (filters?.tag) {
      const targetTag = normalizeTag(filters.tag);
      rows = rows.filter((r) => (tagMap.get(r.id) ?? []).includes(targetTag));
    }

    return rows.map((r) => this.mapRowToSummary(r, tagMap.get(r.id) ?? []));
  }

  async listInbox(limit = 50): Promise<ItemSummary[]> {
    return this.listItems({ status: "inbox", limit });
  }

  async listAllTags(): Promise<Array<{ name: string; count: number }>> {
    const res = await this.pool.query<{ name: string; count: string }>(`
      SELECT t.name, COUNT(it.item_id)::text AS count
      FROM tags t
      LEFT JOIN item_tags it ON it.tag_id = t.id
      GROUP BY t.id, t.name
      ORDER BY COUNT(it.item_id) DESC, t.name ASC
    `);
    return res.rows.map((r) => ({
      name: r.name,
      count: Number.parseInt(r.count, 10),
    }));
  }

  private async fetchRelationsForItem(itemId: string): Promise<{
    outgoing: ItemRelationView[];
    incoming: ItemRelationView[];
  }> {
    const rows = await this.pool.query<{
      id: string;
      source_item_id: string;
      source_title: string;
      source_kind: string;
      target_item_id: string;
      target_title: string;
      target_kind: string;
      relation_type: string;
      reason: string;
      confidence: number;
      created_by: string;
      created_at: Date;
    }>(
      `
      SELECT
        ir.id,
        ir.source_item_id,
        s.title AS source_title,
        s.kind AS source_kind,
        ir.target_item_id,
        t.title AS target_title,
        t.kind AS target_kind,
        ir.relation_type,
        ir.reason,
        ir.confidence,
        ir.created_by,
        ir.created_at
      FROM item_relations ir
      JOIN items s ON s.id = ir.source_item_id
      JOIN items t ON t.id = ir.target_item_id
      WHERE ir.source_item_id = $1 OR ir.target_item_id = $1
      ORDER BY ir.confidence DESC, ir.created_at DESC
    `,
      [itemId],
    );

    const outgoing: ItemRelationView[] = [];
    const incoming: ItemRelationView[] = [];

    for (const r of rows.rows) {
      const view: ItemRelationView = {
        id: r.id,
        sourceItemId: r.source_item_id,
        sourceTitle: r.source_title,
        sourceKind: r.source_kind as ItemKind,
        targetItemId: r.target_item_id,
        targetTitle: r.target_title,
        targetKind: r.target_kind as ItemKind,
        relationType: r.relation_type as RelationType,
        reason: r.reason,
        confidence: r.confidence,
        createdBy: (r.created_by === "user" ? "user" : "ai") as "ai" | "user",
        createdAt: r.created_at.toISOString(),
      };
      if (r.source_item_id === itemId) {
        outgoing.push(view);
      } else {
        incoming.push(view);
      }
    }

    return { outgoing, incoming };
  }

  async getItemDetail(idOrKey: string): Promise<ItemDetail | null> {
    const row = await this.resolveItemRow(idOrKey);
    if (!row) return null;

    const [tagMap, relations] = await Promise.all([
      this.fetchTagsByItemIds([row.id]),
      this.fetchRelationsForItem(row.id),
    ]);

    return {
      ...this.mapRowToSummary(row, tagMap.get(row.id) ?? []),
      contentSnapshot: row.contentSnapshot,
      outgoingRelations: relations.outgoing,
      incomingRelations: relations.incoming,
    };
  }

  async searchItems(rawInput: SearchItemsInput): Promise<SearchResultItem[]> {
    const input = searchItemsInputSchema.parse(rawInput);
    const candidateLimit = Math.max(input.topK * 4, 25);
    const normalizedTags = (input.tags ?? []).map(normalizeTag).filter(Boolean);

    const filterClauses: string[] = [];
    const filterParams: unknown[] = [];

    if (input.kind) {
      filterParams.push(input.kind);
      filterClauses.push(`i.kind = $${filterParams.length}`);
    }

    if (input.status) {
      filterParams.push(input.status);
      filterClauses.push(`i.status = $${filterParams.length}`);
    }

    if (normalizedTags.length > 0) {
      filterParams.push(normalizedTags);
      filterClauses.push(`
        EXISTS (
          SELECT 1
          FROM item_tags it
          JOIN tags t ON t.id = it.tag_id
          WHERE it.item_id = i.id AND t.name = ANY($${filterParams.length}::text[])
        )
      `);
    }

    const wherePrefix =
      filterClauses.length > 0 ? `WHERE ${filterClauses.join(" AND ")}` : "";
    const whereAnd =
      filterClauses.length > 0 ? `AND ${filterClauses.join(" AND ")}` : "";

    const [queryVector] = await this.embedding.embedBatch([input.query], "query");
    const vectorLiteral = toVectorLiteral(queryVector);

    const lexicalParamIdx = filterParams.length + 1;
    const likeParamIdx = filterParams.length + 2;
    const limitParamIdx = filterParams.length + 3;

    const [lexicalRes, factVecRes, ctxVecRes] = await Promise.all([
      this.pool.query<{ id: string }>(
        `
        SELECT i.id
        FROM items i
        ${wherePrefix}
        ${filterClauses.length > 0 ? "AND" : "WHERE"} (
          i.title ILIKE $${likeParamIdx}
          OR i.canonical_key ILIKE $${likeParamIdx}
          OR i.summary ILIKE $${likeParamIdx}
          OR i.description ILIKE $${likeParamIdx}
          OR i.why_interesting ILIKE $${likeParamIdx}
          OR i.integration_ideas ILIKE $${likeParamIdx}
          OR i.notes ILIKE $${likeParamIdx}
          OR array_to_string(i.inputs, ' ') ILIKE $${likeParamIdx}
          OR array_to_string(i.outputs, ' ') ILIKE $${likeParamIdx}
          OR similarity(i.title, $${lexicalParamIdx}) > 0.12
          OR similarity(i.summary, $${lexicalParamIdx}) > 0.08
          OR similarity(i.why_interesting, $${lexicalParamIdx}) > 0.08
        )
        ORDER BY GREATEST(
          similarity(i.title, $${lexicalParamIdx}) * 1.4,
          similarity(i.summary, $${lexicalParamIdx}),
          similarity(i.why_interesting, $${lexicalParamIdx}) * 1.2,
          CASE WHEN i.title ILIKE $${likeParamIdx} THEN 0.9 ELSE 0 END
        ) DESC
        LIMIT $${limitParamIdx}
      `,
        [...filterParams, input.query, `%${input.query}%`, candidateLimit],
      ),
      this.pool.query<{ id: string }>(
        `
        SELECT i.id
        FROM items i
        WHERE i.fact_embedding IS NOT NULL
        ${whereAnd}
        ORDER BY i.fact_embedding <=> $${filterParams.length + 1}::vector
        LIMIT $${filterParams.length + 2}
      `,
        [...filterParams, vectorLiteral, candidateLimit],
      ),
      this.pool.query<{ id: string }>(
        `
        SELECT i.id
        FROM items i
        WHERE i.context_embedding IS NOT NULL
        ${whereAnd}
        ORDER BY i.context_embedding <=> $${filterParams.length + 1}::vector
        LIMIT $${filterParams.length + 2}
      `,
        [...filterParams, vectorLiteral, candidateLimit],
      ),
    ]);

    const fused = fuseWithRrf([
      {
        channel: "lexical",
        weight: 0.95,
        ids: lexicalRes.rows.map((r) => r.id),
      },
      {
        channel: "fact_vector",
        weight: 1.0,
        ids: factVecRes.rows.map((r) => r.id),
      },
      {
        channel: "context_vector",
        weight: 1.15,
        ids: ctxVecRes.rows.map((r) => r.id),
      },
    ]);

    if (fused.length === 0) return [];

    const topCandidateIds = fused
      .slice(0, Math.max(input.topK * 3, 20))
      .map((f) => f.id);

    const [itemRows, tagMap] = await Promise.all([
      this.db.select().from(items).where(inArray(items.id, topCandidateIds)),
      this.fetchTagsByItemIds(topCandidateIds),
    ]);

    const summaryById = new Map<string, ItemSummary>();
    for (const row of itemRows) {
      summaryById.set(row.id, this.mapRowToSummary(row, tagMap.get(row.id) ?? []));
    }

    const fusedById = new Map(fused.map((f) => [f.id, f]));
    const orderedCandidates = topCandidateIds
      .map((id) => summaryById.get(id))
      .filter((r): r is ItemSummary => Boolean(r));

    if (input.useRerank && this.reranker.name !== "none") {
      try {
        const reranked = await this.reranker.rerank(
          input.query,
          orderedCandidates.map((item) => ({
            id: item.id,
            text: serializeForRerank(item),
          })),
          input.topK,
        );

        return reranked
          .map((entry): SearchResultItem | null => {
            const item = summaryById.get(entry.id);
            const f = fusedById.get(entry.id);
            if (!item || !f) return null;
            return {
              item,
              score: entry.score,
              rrfScore: f.rrfScore,
              rerankScore: entry.score,
              matchedChannels: [...f.matchedChannels, `rerank:${this.reranker.name}`],
            };
          })
          .filter((x): x is SearchResultItem => x !== null);
      } catch (err) {
        console.warn(
          `[searchItems] Reranker "${this.reranker.name}" failed; falling back to RRF:`,
          err instanceof Error ? err.message : err,
        );
      }
    }

    return orderedCandidates.slice(0, input.topK).map((item) => {
      const f = fusedById.get(item.id)!;
      return {
        item,
        score: f.rrfScore,
        rrfScore: f.rrfScore,
        rerankScore: null,
        matchedChannels: f.matchedChannels,
      };
    });
  }

  async findRelatedItems(
    idOrKey: string,
    relationType?: RelationType,
  ): Promise<{
    item: ItemSummary;
    explicitRelations: ItemRelationView[];
    semanticSimilar: SearchResultItem[];
    potentialPipelineNext: Array<{
      item: ItemSummary;
      matchedOutputs: string[];
      matchedInputs: string[];
      similarity: number;
    }>;
  }> {
    const detail = await this.getItemDetail(idOrKey);
    if (!detail) {
      throw new Error(`Item not found: "${idOrKey}"`);
    }

    const allExplicit = [...detail.outgoingRelations, ...detail.incomingRelations];
    const explicitRelations = relationType
      ? allExplicit.filter((r) => r.relationType === relationType)
      : allExplicit;

    const queryText = [
      detail.title,
      detail.summary || detail.description,
      detail.whyInteresting,
      detail.tags.join(" "),
    ]
      .filter(Boolean)
      .join(" ");

    const semanticSimilar = queryText
      ? (
          await this.searchItems({
            query: queryText,
            topK: 6,
            useRerank: false,
          })
        )
          .filter((entry) => entry.item.id !== detail.id)
          .slice(0, 5)
      : [];

    const potentialPipelineNext = await this.findDownstreamCandidates(detail);

    return {
      item: detail,
      explicitRelations,
      semanticSimilar,
      potentialPipelineNext,
    };
  }

  private async findDownstreamCandidates(
    source: ItemSummary,
  ): Promise<
    Array<{
      item: ItemSummary;
      matchedOutputs: string[];
      matchedInputs: string[];
      similarity: number;
    }>
  > {
    if (source.outputs.length === 0) return [];

    const [outVec] = await this.embedding.embedBatch(
      [`Inputs: ${source.outputs.join(", ")}`],
      "query",
    );
    const vecLit = toVectorLiteral(outVec);

    const res = await this.pool.query<{ id: string; sim: number }>(
      `
      SELECT
        id,
        1 - (io_embedding <=> $1::vector) AS sim
      FROM items
      WHERE id <> $2
        AND io_embedding IS NOT NULL
        AND array_length(inputs, 1) > 0
      ORDER BY io_embedding <=> $1::vector
      LIMIT 10
    `,
      [vecLit, source.id],
    );

    if (res.rows.length === 0) return [];

    const ids = res.rows.map((r) => r.id);
    const [rows, tagMap] = await Promise.all([
      this.db.select().from(items).where(inArray(items.id, ids)),
      this.fetchTagsByItemIds(ids),
    ]);
    const simMap = new Map(res.rows.map((r) => [r.id, Number(r.sim)]));

    return rows
      .map((row) => {
        const candidate = this.mapRowToSummary(row, tagMap.get(row.id) ?? []);
        const overlap = computeTokenOverlap(source.outputs, candidate.inputs);
        const vectorSim = simMap.get(row.id) ?? 0;
        const combined = overlap.score * 0.65 + Math.max(0, vectorSim) * 0.35;
        return {
          item: candidate,
          matchedOutputs: overlap.matchedA,
          matchedInputs: overlap.matchedB,
          similarity: Number(combined.toFixed(4)),
        };
      })
      .filter((entry) => entry.matchedOutputs.length > 0 || entry.similarity >= 0.25)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 5);
  }

  async suggestPipeline(goalOrItem: string): Promise<PipelineSuggestion> {
    const resolvedSource = await this.resolveItemRow(goalOrItem).catch(() => null);

    const relevantItems = await this.searchItems({
      query: resolvedSource
        ? `${resolvedSource.title} ${resolvedSource.summary} ${resolvedSource.outputs.join(" ")}`
        : goalOrItem,
      topK: 8,
      useRerank: true,
    });

    const seedIds = new Set<string>();
    if (resolvedSource) seedIds.add(resolvedSource.id);
    for (const r of relevantItems.slice(0, 4)) {
      seedIds.add(r.item.id);
    }

    const explicitPaths: PipelineStep[][] = [];
    if (seedIds.size > 0) {
      const pathRows = await this.pool.query<{
        path_ids: string[];
        rel_types: string[];
        reasons: string[];
      }>(
        `
        WITH RECURSIVE pipeline_paths AS (
          SELECT
            ir.source_item_id,
            ir.target_item_id,
            ARRAY[ir.source_item_id, ir.target_item_id] AS path_ids,
            ARRAY[ir.relation_type] AS rel_types,
            ARRAY[ir.reason] AS reasons,
            1 AS depth
          FROM item_relations ir
          WHERE ir.source_item_id = ANY($1::uuid[])
            AND ir.relation_type IN ('feeds_into', 'extends', 'wraps', 'uses', 'implements')

          UNION ALL

          SELECT
            pp.source_item_id,
            ir.target_item_id,
            pp.path_ids || ir.target_item_id,
            pp.rel_types || ir.relation_type,
            pp.reasons || ir.reason,
            pp.depth + 1
          FROM pipeline_paths pp
          JOIN item_relations ir ON ir.source_item_id = pp.target_item_id
          WHERE pp.depth < 3
            AND ir.relation_type IN ('feeds_into', 'extends', 'wraps', 'uses', 'implements')
            AND NOT (ir.target_item_id = ANY(pp.path_ids))
        )
        SELECT path_ids, rel_types, reasons
        FROM pipeline_paths
        ORDER BY array_length(path_ids, 1) DESC
        LIMIT 10
      `,
        [Array.from(seedIds)],
      );

      const allPathIds = Array.from(
        new Set(pathRows.rows.flatMap((row) => row.path_ids)),
      );
      if (allPathIds.length > 0) {
        const [rows, tagMap] = await Promise.all([
          this.db.select().from(items).where(inArray(items.id, allPathIds)),
          this.fetchTagsByItemIds(allPathIds),
        ]);
        const itemById = new Map(
          rows.map((r) => [r.id, this.mapRowToSummary(r, tagMap.get(r.id) ?? [])]),
        );

        for (const row of pathRows.rows) {
          const steps: PipelineStep[] = [];
          for (let i = 0; i < row.path_ids.length; i++) {
            const item = itemById.get(row.path_ids[i]);
            if (!item) continue;
            steps.push({
              item,
              viaRelation:
                i > 0
                  ? {
                      relationType: row.rel_types[i - 1] as RelationType,
                      reason: row.reasons[i - 1] ?? "",
                      inferred: false,
                    }
                  : undefined,
            });
          }
          if (steps.length >= 2) {
            explicitPaths.push(steps);
          }
        }
      }
    }

    const inferredConnections: PipelineSuggestion["inferredConnections"] = [];
    const seenPairs = new Set<string>();

    const checkSeeds = resolvedSource
      ? [
          await this.getItemDetail(resolvedSource.id),
          ...relevantItems.slice(0, 3).map((r) => r.item),
        ].filter((x): x is ItemSummary => Boolean(x))
      : relevantItems.slice(0, 4).map((r) => r.item);

    for (const seed of checkSeeds) {
      const downstream = await this.findDownstreamCandidates(seed);
      for (const cand of downstream) {
        const key = `${seed.id}->${cand.item.id}`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        inferredConnections.push({
          from: seed,
          to: cand.item,
          matchedOutputs: cand.matchedOutputs,
          matchedInputs: cand.matchedInputs,
          similarity: cand.similarity,
        });
      }
    }

    inferredConnections.sort((a, b) => b.similarity - a.similarity);

    return {
      goalOrSource: goalOrItem,
      explicitPaths,
      inferredConnections: inferredConnections.slice(0, 8),
      relevantItems,
    };
  }

  async upsertRelation(params: {
    source: string;
    target: string;
    relationType: RelationType;
    reason?: string;
    confidence?: number;
    createdBy?: "ai" | "user";
  }): Promise<ItemRelationView> {
    const sourceItem = await this.resolveItemRow(params.source);
    const targetItem = await this.resolveItemRow(params.target);

    if (!sourceItem) {
      throw new Error(`Source item not found: "${params.source}"`);
    }
    if (!targetItem) {
      throw new Error(`Target item not found: "${params.target}"`);
    }
    if (sourceItem.id === targetItem.id) {
      throw new Error("Cannot create a relation from an item to itself");
    }

    const [row] = await this.db
      .insert(itemRelations)
      .values({
        sourceItemId: sourceItem.id,
        targetItemId: targetItem.id,
        relationType: params.relationType,
        reason: params.reason ?? "",
        confidence: params.confidence ?? 0.9,
        createdBy: params.createdBy ?? "user",
      })
      .onConflictDoUpdate({
        target: [
          itemRelations.sourceItemId,
          itemRelations.targetItemId,
          itemRelations.relationType,
        ],
        set: {
          reason: params.reason ?? "",
          confidence: params.confidence ?? 0.9,
          createdBy: params.createdBy ?? "user",
        },
      })
      .returning();

    return {
      id: row.id,
      sourceItemId: sourceItem.id,
      sourceTitle: sourceItem.title,
      sourceKind: sourceItem.kind as ItemKind,
      targetItemId: targetItem.id,
      targetTitle: targetItem.title,
      targetKind: targetItem.kind as ItemKind,
      relationType: row.relationType as RelationType,
      reason: row.reason,
      confidence: row.confidence,
      createdBy: (row.createdBy === "user" ? "user" : "ai") as "ai" | "user",
      createdAt: row.createdAt.toISOString(),
    };
  }

  async deleteRelation(relationId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(itemRelations)
      .where(eq(itemRelations.id, relationId))
      .returning({ id: itemRelations.id });
    return deleted.length > 0;
  }

  async getGraphData(): Promise<GraphData> {
    const nodes = await this.listItems({ limit: 300 });
    const edgeRows = await this.pool.query<{
      id: string;
      source_item_id: string;
      source_title: string;
      source_kind: string;
      target_item_id: string;
      target_title: string;
      target_kind: string;
      relation_type: string;
      reason: string;
      confidence: number;
      created_by: string;
      created_at: Date;
    }>(`
      SELECT
        ir.id,
        ir.source_item_id,
        s.title AS source_title,
        s.kind AS source_kind,
        ir.target_item_id,
        t.title AS target_title,
        t.kind AS target_kind,
        ir.relation_type,
        ir.reason,
        ir.confidence,
        ir.created_by,
        ir.created_at
      FROM item_relations ir
      JOIN items s ON s.id = ir.source_item_id
      JOIN items t ON t.id = ir.target_item_id
      ORDER BY ir.created_at DESC
    `);

    const edges: ItemRelationView[] = edgeRows.rows.map((r) => ({
      id: r.id,
      sourceItemId: r.source_item_id,
      sourceTitle: r.source_title,
      sourceKind: r.source_kind as ItemKind,
      targetItemId: r.target_item_id,
      targetTitle: r.target_title,
      targetKind: r.target_kind as ItemKind,
      relationType: r.relation_type as RelationType,
      reason: r.reason,
      confidence: r.confidence,
      createdBy: (r.created_by === "user" ? "user" : "ai") as "ai" | "user",
      createdAt: r.created_at.toISOString(),
    }));

    return { nodes, edges };
  }

  async reindexAllItems(): Promise<{
    total: number;
    reindexed: number;
    failed: number;
    provider: string;
    durationMs: number;
  }> {
    const started = Date.now();
    const rows = await this.db.select().from(items);
    const tagMap = await this.fetchTagsByItemIds(rows.map((r) => r.id));

    let reindexed = 0;
    let failed = 0;
    const activeProvider = this.embedding;

    for (const row of rows) {
      try {
        const texts = buildEmbeddingTexts({
          kind: row.kind as ItemKind,
          title: row.title,
          url: row.url,
          description: row.description,
          summary: row.summary,
          keyFeatures: row.keyFeatures ?? [],
          techStack: row.techStack ?? [],
          contentSnapshot: row.contentSnapshot,
          whyInteresting: row.whyInteresting,
          integrationIdeas: row.integrationIdeas,
          notes: row.notes,
          highlights: row.metadata?.highlights,
          tags: tagMap.get(row.id) ?? [],
          inputs: row.inputs ?? [],
          outputs: row.outputs ?? [],
        });

        const [factEmbedding, contextEmbedding, ioEmbedding] =
          await activeProvider.embedBatch(
            [texts.factText, texts.contextText, texts.ioText],
            "document",
          );

        await this.db
          .update(items)
          .set({
            factEmbedding,
            contextEmbedding,
            ioEmbedding,
          })
          .where(eq(items.id, row.id));
        reindexed++;
      } catch (err) {
        failed++;
        console.warn(
          `[reindexAllItems] Failed for ${row.canonicalKey}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }

    return {
      total: rows.length,
      reindexed,
      failed,
      provider: activeProvider.name,
      durationMs: Date.now() - started,
    };
  }

  async getItemBibtex(idOrKey: string): Promise<string> {
    const detail = await this.getItemDetail(idOrKey);
    if (!detail) {
      throw new Error(`Item not found: "${idOrKey}"`);
    }
    return generateBibtex(detail);
  }

  async importBibtex(
    rawBibtex: string,
    options: { whyInteresting?: string; tags?: string[] } = {},
  ): Promise<{
    parsed: number;
    imported: ItemDetail[];
    errors: Array<{ key: string; error: string }>;
  }> {
    const entries = parseBibtex(rawBibtex);
    if (entries.length === 0) {
      throw new Error("유효한 BibTeX 엔트리(@article, @inproceedings 등)를 찾지 못했습니다.");
    }

    const imported: ItemDetail[] = [];
    const errors: Array<{ key: string; error: string }> = [];

    for (const entry of entries) {
      try {
        const canonicalKey = entry.doi
          ? `doi:${entry.doi.toLowerCase()}`
          : entry.arxivId
            ? `arxiv:${entry.arxivId.toLowerCase()}`
            : `bibtex:${entry.citationKey.toLowerCase()}`;

        const extraTags = Array.from(
          new Set(["paper", ...(options.tags ?? [])]),
        );

        const contentParts = [
          `Title: ${entry.title}`,
          entry.authors.length > 0 ? `Authors: ${entry.authors.join(", ")}` : "",
          entry.venue ? `Venue: ${entry.venue}` : "",
          entry.year ? `Year: ${entry.year}` : "",
          entry.doi ? `DOI: ${entry.doi}` : "",
          entry.abstract ? `\nAbstract:\n${entry.abstract}` : "",
        ].filter(Boolean);

        const { item } = await this.saveItem(
          {
            canonicalKey,
            url: entry.url,
            kind: "paper",
            title: entry.title,
            status: "inbox",
            summary: entry.abstract?.slice(0, 400) ?? "",
            keyFeatures: [],
            techStack: [],
            inputs: [],
            outputs: [],
            whyInteresting: options.whyInteresting ?? "",
            integrationIdeas: "",
            notes: "",
            contentSnapshot: contentParts.join("\n"),
            tags: extraTags,
            relations: [],
            refreshSource: false,
          },
          "user",
        );

        // Merge parsed BibTeX metadata directly into item metadata
        const mergedMeta: ItemMetadata = {
          ...item.metadata,
          authors: entry.authors.length > 0 ? entry.authors : item.metadata.authors,
          year: entry.year ?? item.metadata.year,
          venue: entry.venue ?? item.metadata.venue,
          doi: entry.doi ?? item.metadata.doi,
          arxivId: entry.arxivId ?? item.metadata.arxivId,
          bibtex: entry.raw,
          extractedVia: "bibtex-import",
        };

        await this.db
          .update(items)
          .set({ metadata: mergedMeta, updatedAt: new Date() })
          .where(eq(items.id, item.id));

        const reloaded = await this.getItemDetail(item.id);
        if (reloaded) imported.push(reloaded);
      } catch (err) {
        errors.push({
          key: entry.citationKey,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      parsed: entries.length,
      imported,
      errors,
    };
  }

  async saveUploadedPdf(params: {
    fileId: string;
    fileName: string;
    fileSize: number;
    buffer: Uint8Array;
    title?: string;
    whyInteresting?: string;
    tags?: string[];
  }): Promise<ItemDetail> {
    const extracted = await extractPdfInfo(params.buffer, params.fileName);

    // Optional academic metadata enrichment if DOI or arXiv ID was spotted inside the PDF
    let enrichedMeta: ItemMetadata = {};
    let enrichedTitle = params.title?.trim() || extracted.title;
    let enrichedUrl: string | undefined;
    let canonicalKey = `pdf:${params.fileId}`;
    let enrichedTags: string[] = [];

    const academicProbe = extracted.detectedArxivId
      ? `arxiv:${extracted.detectedArxivId}`
      : extracted.detectedDoi
        ? extracted.detectedDoi
        : null;

    if (academicProbe) {
      try {
        const snap = await this.ingestor.ingest(academicProbe);
        enrichedMeta = snap.metadata;
        if (!params.title?.trim() && snap.title) enrichedTitle = snap.title;
        enrichedUrl = snap.url;
        canonicalKey = snap.canonicalKey;
        enrichedTags = snap.suggestedTags;
      } catch {
        // Offline or lookup miss — keep PDF extracted metadata
      }
    }

    const mergedTags = Array.from(
      new Set(["paper", "pdf", ...enrichedTags, ...(params.tags ?? [])]),
    );

    const { item } = await this.saveItem(
      {
        canonicalKey,
        url: enrichedUrl,
        kind: "paper",
        title: enrichedTitle,
        status: "inbox",
        summary: "",
        keyFeatures: [],
        techStack: [],
        inputs: [],
        outputs: [],
        whyInteresting: params.whyInteresting ?? "",
        integrationIdeas: "",
        notes: "",
        contentSnapshot: extracted.text,
        tags: mergedTags,
        relations: [],
        refreshSource: false,
      },
      "user",
    );

    const nextMeta: ItemMetadata = {
      ...item.metadata,
      ...enrichedMeta,
      authors:
        enrichedMeta.authors ??
        (extracted.author ? [extracted.author] : item.metadata.authors),
      doi: enrichedMeta.doi ?? extracted.detectedDoi ?? item.metadata.doi,
      arxivId:
        enrichedMeta.arxivId ?? extracted.detectedArxivId ?? item.metadata.arxivId,
      fileId: params.fileId,
      fileName: params.fileName,
      fileSize: params.fileSize,
      pageCount: extracted.totalPages,
      extractedVia: academicProbe
        ? `pdf+${enrichedMeta.extractedVia ?? "lookup"}`
        : "pdf-upload",
    };

    await this.db
      .update(items)
      .set({ metadata: nextMeta, updatedAt: new Date() })
      .where(eq(items.id, item.id));

    const reloaded = await this.getItemDetail(item.id);
    if (!reloaded) {
      throw new Error("Failed to reload uploaded PDF item");
    }
    return reloaded;
  }

  async enrichItem(idOrKey: string): Promise<{
    item: ItemDetail;
    linkedRelations: number;
    provider: string;
    model: string;
  }> {
    const provider = this.llm;
    if (!provider) {
      throw new Error(
        "자동 정리 LLM이 설정되지 않았습니다. Settings Studio에서 LLM 프로바이더를 활성화하세요.",
      );
    }

    const detail = await this.getItemDetail(idOrKey);
    if (!detail) {
      throw new Error(`Item not found: "${idOrKey}"`);
    }

    // Gather existing archive candidates so the LLM can link relations
    const probeQuery = [
      detail.title,
      detail.description,
      detail.whyInteresting,
      detail.contentSnapshot.slice(0, 800),
    ]
      .filter(Boolean)
      .join(" ");

    const candidates = probeQuery.trim()
      ? (
          await this.searchItems({
            query: probeQuery,
            topK: 7,
            useRerank: false,
          })
        )
          .filter((r) => r.item.id !== detail.id)
          .slice(0, 6)
          .map((r) => ({
            canonicalKey: r.item.canonicalKey,
            kind: r.item.kind,
            title: r.item.title,
            summary: r.item.summary || r.item.description,
            inputs: r.item.inputs,
            outputs: r.item.outputs,
          }))
      : [];

    const systemPrompt = `You are Weft, a personal technical knowledge graph curator.
Analyze the provided item and return ONLY a single valid JSON object with this exact schema:
{
  "summary": "2-3 sentence concise Korean summary explaining what this is and what problem it solves",
  "keyFeatures": ["3 to 6 concise Korean bullet points of key capabilities or insights"],
  "techStack": ["key languages, frameworks, models, or protocols"],
  "inputs": ["kebab-case English semantic input formats ONLY if this is a tool/repo/model (e.g. single-image, pdf, markdown); otherwise []"],
  "outputs": ["kebab-case English semantic output formats ONLY if this is a tool/repo/model (e.g. layered-psd, json, embeddings); otherwise []"],
  "tags": ["3 to 7 lowercase kebab-case tags"],
  "integrationIdeas": "1-2 Korean sentences on practical workflow/integration ideas",
  "relations": [
    {
      "targetItem": "EXACT canonicalKey from existingCandidates",
      "relationType": "feeds_into|similar_to|alternative_to|extends|wraps|uses|implements|explains|reviews|cites|related_to",
      "direction": "outgoing|incoming",
      "reason": "short Korean reason why they connect",
      "confidence": 0.85
    }
  ]
}
Rules:
- Only include relations to items present in existingCandidates when genuinely meaningful (confidence >= 0.65). Otherwise return [].
- Never invent URLs or fake facts. Keep Korean phrasing crisp and natural.`;

    const userPrompt = JSON.stringify(
      {
        item: {
          canonicalKey: detail.canonicalKey,
          kind: detail.kind,
          title: detail.title,
          url: detail.url,
          description: detail.description,
          userWhyInteresting: detail.whyInteresting,
          existingTags: detail.tags,
          metadata: {
            language: detail.metadata.language,
            topics: detail.metadata.topics,
            authors: detail.metadata.authors,
            venue: detail.metadata.venue,
            year: detail.metadata.year,
            siteName: detail.metadata.siteName,
          },
          contentSnapshot: detail.contentSnapshot.slice(0, 6000),
        },
        existingCandidates: candidates,
      },
      null,
      2,
    );

    const rawJson = await provider.completeJson(systemPrompt, userPrompt);
    const parsedObj = extractJsonObject(rawJson);
    const enriched = llmEnrichmentSchema.parse(parsedObj);

    const mergedTags = Array.from(
      new Set([
        ...detail.tags,
        ...enriched.tags.map(normalizeTag).filter(Boolean),
      ]),
    ).slice(0, 10);

    const validRelations: RelationInput[] = enriched.relations
      .filter((r) => r.confidence >= 0.65)
      .map((r) => ({
        targetItem: r.targetItem,
        relationType: r.relationType,
        reason: r.reason,
        confidence: r.confidence,
        direction: r.direction,
      }));

    // Preserve user's own whyInteresting and notes; promote inbox -> watching
    const nextStatus: ItemStatus =
      detail.status === "inbox" ? "watching" : detail.status;

    const updated = await this.updateItem(
      {
        idOrKey: detail.id,
        status: nextStatus,
        summary: enriched.summary || detail.summary,
        keyFeatures:
          enriched.keyFeatures.length > 0
            ? enriched.keyFeatures
            : detail.keyFeatures,
        techStack:
          enriched.techStack.length > 0 ? enriched.techStack : detail.techStack,
        inputs: enriched.inputs.length > 0 ? enriched.inputs : detail.inputs,
        outputs:
          enriched.outputs.length > 0 ? enriched.outputs : detail.outputs,
        integrationIdeas: detail.integrationIdeas || enriched.integrationIdeas,
        tags: mergedTags,
        addRelations: validRelations,
        refreshSource: false,
      },
      "ai",
    );

    const linkedRelations =
      updated.outgoingRelations.length +
      updated.incomingRelations.length -
      (detail.outgoingRelations.length + detail.incomingRelations.length);

    return {
      item: updated,
      linkedRelations: Math.max(0, linkedRelations),
      provider: provider.name,
      model: provider.model,
    };
  }

  async enrichInboxBatch(limit = 10): Promise<{
    total: number;
    enriched: number;
    failed: number;
    errors: Array<{ title: string; error: string }>;
  }> {
    if (!this.llm) {
      throw new Error(
        "자동 정리 LLM이 설정되지 않았습니다. Settings Studio에서 먼저 설정해주세요.",
      );
    }

    const inboxItems = await this.listInbox(limit);
    let enriched = 0;
    let failed = 0;
    const errors: Array<{ title: string; error: string }> = [];

    for (const item of inboxItems) {
      try {
        await this.enrichItem(item.id);
        enriched++;
      } catch (err) {
        failed++;
        errors.push({
          title: item.title,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      total: inboxItems.length,
      enriched,
      failed,
      errors,
    };
  }
}
