import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  ITEM_KINDS,
  ITEM_STATUSES,
  type KnowledgeService,
  RELATION_TYPES,
} from "@weft/core";
import { z } from "zod";

const relationInputField = z.object({
  targetItem: z
    .string()
    .min(1)
    .describe(
      "Existing item UUID, canonical_key (e.g. github:owner/repo, arxiv:2501.12345), owner/repo slug, or URL",
    ),
  relationType: z.enum(RELATION_TYPES),
  reason: z.string().default("").describe("Why these two items are connected"),
  confidence: z.number().min(0).max(1).default(0.9),
  direction: z
    .enum(["outgoing", "incoming"])
    .default("outgoing")
    .describe(
      "outgoing: current item -> targetItem (e.g. tool-a feeds_into tool-b); incoming: targetItem -> current item",
    ),
});

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function createMcpServer(service: KnowledgeService): McpServer {
  const server = new McpServer({
    name: "weft",
    version: "0.2.0",
  });

  server.tool(
    "inspect_url",
    "Step 1 of saving any URL or academic identifier (GitHub repo, DOI 10.xxxx/..., arXiv, OpenReview, Semantic Scholar, HuggingFace Papers, YouTube video, blog article, or bookmark). Auto-routes to the right extractor, captures a clean content snapshot + metadata, AND returns existing related items already in the archive. After inspecting, synthesize structured fields and relation edges, then call save_item.",
    {
      url: z
        .string()
        .min(1)
        .describe(
          "Any URL (GitHub, DOI, arXiv, OpenReview, Semantic Scholar, HF Papers, YouTube, web article), bare DOI (10.xxxx/...), or GitHub owner/repo slug",
        ),
    },
    async ({ url }) => {
      const result = await service.inspectUrl(url);
      return jsonResult(result);
    },
  );

  server.tool(
    "save_item",
    "Step 2 of saving any knowledge item (github_repo, paper, article, video, bookmark, or URL-less note). Upserts structured summary, I/O signature, why_interesting, integration_ideas, highlights, tags, and typed relation edges, and indexes 3-channel embeddings (facts, context, I/O).",
    {
      url: z
        .string()
        .optional()
        .describe("Source URL or owner/repo slug (omit for standalone notes)"),
      kind: z
        .enum(ITEM_KINDS)
        .optional()
        .describe("Auto-detected from URL if omitted; use 'note' for standalone notes"),
      title: z
        .string()
        .optional()
        .describe("Human-readable title (auto-filled from source if omitted)"),
      status: z.enum(ITEM_STATUSES).default("watching"),
      summary: z
        .string()
        .describe("Concise explanation of what this item is / solves"),
      keyFeatures: z
        .array(z.string())
        .default([])
        .describe("Key capabilities, insights, or takeaways"),
      techStack: z
        .array(z.string())
        .default([])
        .describe("Core languages, frameworks, models, or tools mentioned"),
      inputs: z
        .array(z.string())
        .default([])
        .describe(
          "Semantic input formats for tools/repos (e.g., single-anime-image, layered-psd)",
        ),
      outputs: z
        .array(z.string())
        .default([])
        .describe(
          "Semantic output formats for tools/repos (e.g., layered-psd, live2d-cmo3)",
        ),
      requirements: z
        .object({
          gpu: z.boolean().optional(),
          runtime: z.array(z.string()).optional(),
          os: z.array(z.string()).optional(),
          wrappers: z.array(z.string()).optional(),
          notes: z.string().optional(),
        })
        .optional(),
      whyInteresting: z
        .string()
        .default("")
        .describe("User's personal reason for remembering this item"),
      integrationIdeas: z
        .string()
        .default("")
        .describe("How to connect or apply this item in workflows/projects"),
      notes: z.string().default("").describe("Additional free-form notes"),
      highlights: z
        .array(z.string())
        .optional()
        .describe("Important quoted passages or highlights"),
      tags: z.array(z.string()).default([]).describe("Curated topic tags"),
      relations: z
        .array(relationInputField)
        .default([])
        .describe(
          "Typed relation edges (feeds_into, similar_to, alternative_to, extends, wraps, uses, implements, explains, reviews, cites, related_to)",
        ),
      refreshSource: z
        .boolean()
        .default(true)
        .describe("Whether to fetch live metadata/content snapshot from source URL"),
    },
    async (args) => {
      const saved = await service.saveItem(args, "ai");
      return jsonResult(saved);
    },
  );

  server.tool(
    "update_item",
    "Update an existing knowledge item's notes, why_interesting, integration_ideas, status, I/O signature, highlights, tags, relations, or re-fetch its source metadata/content.",
    {
      idOrKey: z
        .string()
        .min(1)
        .describe("Item UUID, canonical_key, owner/repo slug, URL, or exact title"),
      kind: z.enum(ITEM_KINDS).optional(),
      title: z.string().optional(),
      status: z.enum(ITEM_STATUSES).optional(),
      summary: z.string().optional(),
      keyFeatures: z.array(z.string()).optional(),
      techStack: z.array(z.string()).optional(),
      inputs: z.array(z.string()).optional(),
      outputs: z.array(z.string()).optional(),
      whyInteresting: z.string().optional(),
      integrationIdeas: z.string().optional(),
      notes: z.string().optional(),
      highlights: z.array(z.string()).optional(),
      tags: z.array(z.string()).optional(),
      addRelations: z.array(relationInputField).optional(),
      refreshSource: z.boolean().optional(),
    },
    async (args) => {
      const updated = await service.updateItem(args, "ai");
      return jsonResult(updated);
    },
  );

  server.tool(
    "list_inbox",
    "List items captured quickly with status='inbox' (via Bookmarklet, mobile shortcut, or Web UI) that still need AI summarization, I/O tagging, and relation linking.",
    {
      limit: z.number().int().min(1).max(100).default(20),
    },
    async ({ limit }) => {
      const items = await service.listInbox(limit);
      return jsonResult({ count: items.length, items });
    },
  );

  server.tool(
    "search_items",
    "Search across all saved GitHub repos, papers, articles, videos, bookmarks, and notes using multilingual Hybrid Retrieval (Trigram + Fact/Context Vectors via RRF) + Cross-Encoder Reranking.",
    {
      query: z.string().min(1).describe("Natural-language query (Korean or English)"),
      kind: z.enum(ITEM_KINDS).optional(),
      status: z.enum(ITEM_STATUSES).optional(),
      tags: z.array(z.string()).optional(),
      topK: z.number().int().min(1).max(30).default(8),
      useRerank: z.boolean().default(true),
    },
    async (args) => {
      const results = await service.searchItems(args);
      return jsonResult({ count: results.length, results });
    },
  );

  server.tool(
    "get_item_detail",
    "Get full details of a saved item, including its archived content snapshot, highlights, metadata, user context notes, and all outgoing/incoming relation edges.",
    {
      idOrKey: z
        .string()
        .min(1)
        .describe("Item UUID, canonical_key, owner/repo slug, URL, or exact title"),
    },
    async ({ idOrKey }) => {
      const detail = await service.getItemDetail(idOrKey);
      if (!detail) {
        return jsonResult({ found: false, query: idOrKey });
      }
      return jsonResult({ found: true, item: detail });
    },
  );

  server.tool(
    "find_related_items",
    "Find items related to a given item: explicit graph edges (filtered optionally by relationType), semantically similar items across all kinds, and potential downstream pipeline candidates matching its outputs.",
    {
      idOrKey: z
        .string()
        .min(1)
        .describe("Item UUID, canonical_key, owner/repo slug, URL, or exact title"),
      relationType: z.enum(RELATION_TYPES).optional(),
    },
    async ({ idOrKey, relationType }) => {
      const related = await service.findRelatedItems(idOrKey, relationType);
      return jsonResult(related);
    },
  );

  server.tool(
    "suggest_pipeline",
    "Suggest multi-step tool/repo/paper combinations and pipelines for a workflow goal (e.g. 'single anime illustration to Live2D model') or starting from an existing item.",
    {
      goalOrItem: z
        .string()
        .min(1)
        .describe("Workflow goal description OR starting item key/slug/UUID"),
    },
    async ({ goalOrItem }) => {
      const suggestion = await service.suggestPipeline(goalOrItem);
      return jsonResult(suggestion);
    },
  );

  server.tool(
    "import_bibtex",
    "Import one or more academic papers from a raw BibTeX (.bib) string into Weft as paper items, indexing their titles, authors, venues, DOIs, and abstracts.",
    {
      bibtex: z.string().min(1).describe("Raw BibTeX string (@article{...}, @inproceedings{...})"),
      whyInteresting: z
        .string()
        .default("")
        .describe("Optional note applied to imported entries"),
      tags: z.array(z.string()).default([]).describe("Optional extra tags"),
    },
    async ({ bibtex, whyInteresting, tags }) => {
      const result = await service.importBibtex(bibtex, {
        whyInteresting,
        tags,
      });
      return jsonResult(result);
    },
  );

  server.resource(
    "archive-index",
    "archive://index",
    {
      description:
        "Compact index of all curated items (repos, papers, articles, videos, bookmarks, notes) with kind, status, I/O signature, tags, and why_interesting notes.",
      mimeType: "application/json",
    },
    async () => {
      const all = await service.listItems({ limit: 200 });
      const compact = all.map((item) => ({
        canonicalKey: item.canonicalKey,
        kind: item.kind,
        title: item.title,
        url: item.url,
        status: item.status,
        summary: item.summary || item.description,
        inputs: item.inputs,
        outputs: item.outputs,
        whyInteresting: item.whyInteresting,
        tags: item.tags,
      }));
      return {
        contents: [
          {
            uri: "archive://index",
            mimeType: "application/json",
            text: JSON.stringify(compact, null, 2),
          },
        ],
      };
    },
  );

  return server;
}
