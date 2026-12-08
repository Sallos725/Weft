import { z } from "zod";

export const ITEM_KINDS = [
  "github_repo",
  "paper",
  "article",
  "video",
  "bookmark",
  "note",
] as const;

export type ItemKind = (typeof ITEM_KINDS)[number];

export const ITEM_STATUSES = [
  "inbox",
  "watching",
  "tried",
  "integrated",
  "archived",
] as const;

export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const RELATION_TYPES = [
  "feeds_into",
  "similar_to",
  "alternative_to",
  "extends",
  "wraps",
  "uses",
  "implements",
  "explains",
  "reviews",
  "cites",
  "related_to",
] as const;

export type RelationType = (typeof RELATION_TYPES)[number];

export const itemRequirementsSchema = z
  .object({
    gpu: z.boolean().optional(),
    runtime: z.array(z.string()).optional(),
    os: z.array(z.string()).optional(),
    wrappers: z.array(z.string()).optional(),
    notes: z.string().optional(),
  })
  .default({});

export type ItemRequirements = z.infer<typeof itemRequirementsSchema>;

export const itemMetadataSchema = z
  .object({
    // GitHub specific
    fullName: z.string().optional(),
    stars: z.number().optional(),
    forks: z.number().optional(),
    language: z.string().nullable().optional(),
    topics: z.array(z.string()).optional(),
    license: z.string().nullable().optional(),
    latestRelease: z.string().nullable().optional(),
    pushedAt: z.string().nullable().optional(),
    topLevelFiles: z.array(z.string()).optional(),
    manifestSnippets: z.record(z.string()).optional(),
    // Paper / Academic specific
    arxivId: z.string().optional(),
    doi: z.string().optional(),
    openReviewId: z.string().optional(),
    semanticScholarId: z.string().optional(),
    authors: z.array(z.string()).optional(),
    pdfUrl: z.string().optional(),
    publishedAt: z.string().optional(),
    year: z.number().optional(),
    venue: z.string().optional(),
    citationCount: z.number().optional(),
    bibtex: z.string().optional(),
    // Uploaded local file (PDF) specific
    fileId: z.string().optional(),
    fileName: z.string().optional(),
    fileSize: z.number().optional(),
    pageCount: z.number().optional(),
    // Web / Article / Video specific
    siteName: z.string().optional(),
    author: z.string().optional(),
    channelName: z.string().optional(),
    imageUrl: z.string().optional(),
    highlights: z.array(z.string()).optional(),
    extractedVia: z.string().optional(),
  })
  .passthrough()
  .default({});

export type ItemMetadata = z.infer<typeof itemMetadataSchema>;

export const relationInputSchema = z.object({
  targetItem: z
    .string()
    .min(1)
    .describe(
      "Target item UUID, canonical_key (e.g. github:owner/repo), owner/repo slug, or URL",
    ),
  relationType: z.enum(RELATION_TYPES),
  reason: z.string().default(""),
  confidence: z.number().min(0).max(1).default(0.9),
  direction: z
    .enum(["outgoing", "incoming"])
    .default("outgoing")
    .describe(
      "outgoing: current item -> targetItem; incoming: targetItem -> current item",
    ),
});

export type RelationInput = z.infer<typeof relationInputSchema>;

export const saveItemInputSchema = z.object({
  url: z
    .string()
    .optional()
    .describe("Source URL or owner/repo slug. Optional for kind='note'."),
  canonicalKey: z.string().optional(),
  kind: z.enum(ITEM_KINDS).optional(),
  title: z.string().optional(),
  status: z.enum(ITEM_STATUSES).default("watching"),
  summary: z.string().default(""),
  keyFeatures: z.array(z.string()).default([]),
  techStack: z.array(z.string()).default([]),
  inputs: z
    .array(z.string())
    .default([])
    .describe("Semantic input formats (e.g., single-anime-image, layered-psd)"),
  outputs: z
    .array(z.string())
    .default([])
    .describe("Semantic output formats (e.g., layered-psd, live2d-cmo3)"),
  requirements: itemRequirementsSchema.optional(),
  whyInteresting: z.string().default(""),
  integrationIdeas: z.string().default(""),
  notes: z.string().default(""),
  contentSnapshot: z.string().optional(),
  highlights: z.array(z.string()).optional(),
  tags: z.array(z.string()).default([]),
  relations: z.array(relationInputSchema).default([]),
  refreshSource: z.boolean().default(true),
});

export type SaveItemInput = z.infer<typeof saveItemInputSchema>;

export const updateItemInputSchema = z.object({
  idOrKey: z.string().min(1),
  kind: z.enum(ITEM_KINDS).optional(),
  title: z.string().optional(),
  status: z.enum(ITEM_STATUSES).optional(),
  summary: z.string().optional(),
  keyFeatures: z.array(z.string()).optional(),
  techStack: z.array(z.string()).optional(),
  inputs: z.array(z.string()).optional(),
  outputs: z.array(z.string()).optional(),
  requirements: itemRequirementsSchema.optional(),
  whyInteresting: z.string().optional(),
  integrationIdeas: z.string().optional(),
  notes: z.string().optional(),
  highlights: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  addRelations: z.array(relationInputSchema).optional(),
  refreshSource: z.boolean().optional(),
});

export type UpdateItemInput = z.infer<typeof updateItemInputSchema>;

export const searchItemsInputSchema = z.object({
  query: z.string().min(1),
  kind: z.enum(ITEM_KINDS).optional(),
  status: z.enum(ITEM_STATUSES).optional(),
  tags: z.array(z.string()).optional(),
  topK: z.number().int().min(1).max(50).default(10),
  useRerank: z.boolean().default(true),
});

export type SearchItemsInput = z.infer<typeof searchItemsInputSchema>;

export interface GitHubRepoSnapshot {
  fullName: string;
  owner: string;
  name: string;
  url: string;
  description: string;
  stars: number;
  forks: number;
  language: string | null;
  topics: string[];
  license: string | null;
  defaultBranch: string;
  latestRelease: string | null;
  pushedAt: string | null;
  readmeExcerpt: string;
  topLevelFiles: string[];
  manifestSnippets: Record<string, string>;
}

export interface IngestedSnapshot {
  canonicalKey: string;
  kind: ItemKind;
  title: string;
  url: string;
  description: string;
  contentSnapshot: string;
  suggestedTags: string[];
  metadata: ItemMetadata;
}

export interface ItemSummary {
  id: string;
  canonicalKey: string;
  kind: ItemKind;
  title: string;
  url: string | null;
  description: string;
  metadata: ItemMetadata;
  status: ItemStatus;
  summary: string;
  keyFeatures: string[];
  techStack: string[];
  inputs: string[];
  outputs: string[];
  requirements: ItemRequirements;
  whyInteresting: string;
  integrationIdeas: string;
  notes: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ItemRelationView {
  id: string;
  sourceItemId: string;
  sourceTitle: string;
  sourceKind: ItemKind;
  targetItemId: string;
  targetTitle: string;
  targetKind: ItemKind;
  relationType: RelationType;
  reason: string;
  confidence: number;
  createdBy: "ai" | "user";
  createdAt: string;
}

export interface ItemDetail extends ItemSummary {
  contentSnapshot: string;
  outgoingRelations: ItemRelationView[];
  incomingRelations: ItemRelationView[];
}

export interface SearchResultItem {
  item: ItemSummary;
  score: number;
  rrfScore: number;
  rerankScore: number | null;
  matchedChannels: string[];
}

export interface InspectUrlResult {
  snapshot: IngestedSnapshot;
  existingItem: ItemDetail | null;
  relatedCandidates: Array<{
    id: string;
    canonicalKey: string;
    kind: ItemKind;
    title: string;
    summary: string;
    inputs: string[];
    outputs: string[];
    whyInteresting: string;
    score: number;
  }>;
}

export interface PipelineStep {
  item: ItemSummary;
  viaRelation?: {
    relationType: RelationType;
    reason: string;
    inferred: boolean;
  };
}

export interface PipelineSuggestion {
  goalOrSource: string;
  explicitPaths: PipelineStep[][];
  inferredConnections: Array<{
    from: ItemSummary;
    to: ItemSummary;
    matchedOutputs: string[];
    matchedInputs: string[];
    similarity: number;
  }>;
  relevantItems: SearchResultItem[];
}

export interface GraphData {
  nodes: ItemSummary[];
  edges: ItemRelationView[];
}
