export type ItemKind =
  | "github_repo"
  | "paper"
  | "article"
  | "video"
  | "bookmark"
  | "note";

export type ItemStatus =
  | "inbox"
  | "watching"
  | "tried"
  | "integrated"
  | "archived";

export type RelationType =
  | "feeds_into"
  | "similar_to"
  | "alternative_to"
  | "extends"
  | "wraps"
  | "uses"
  | "implements"
  | "explains"
  | "reviews"
  | "cites"
  | "related_to";

export interface ItemMetadata {
  fullName?: string;
  stars?: number;
  forks?: number;
  language?: string | null;
  topics?: string[];
  license?: string | null;
  latestRelease?: string | null;
  pushedAt?: string | null;
  arxivId?: string;
  authors?: string[];
  pdfUrl?: string;
  publishedAt?: string;
  siteName?: string;
  author?: string;
  channelName?: string;
  imageUrl?: string;
  highlights?: string[];
  extractedVia?: string;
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
  whyInteresting: string;
  integrationIdeas: string;
  notes: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ItemRelation {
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
  outgoingRelations: ItemRelation[];
  incomingRelations: ItemRelation[];
}

export interface SearchResult {
  item: ItemSummary;
  score: number;
  rrfScore: number;
  rerankScore: number | null;
  matchedChannels: string[];
}

export interface GraphData {
  nodes: ItemSummary[];
  edges: ItemRelation[];
}

export interface PipelineSuggestion {
  goalOrSource: string;
  explicitPaths: Array<
    Array<{
      item: ItemSummary;
      viaRelation?: {
        relationType: RelationType;
        reason: string;
        inferred: boolean;
      };
    }>
  >;
  inferredConnections: Array<{
    from: ItemSummary;
    to: ItemSummary;
    matchedOutputs: string[];
    matchedInputs: string[];
    similarity: number;
  }>;
  relevantItems: SearchResult[];
}

export interface HealthInfo {
  ok: boolean;
  embeddingProvider: string;
  rerankerProvider: string;
  readerFallbackEnabled: boolean;
  authEnabled: boolean;
}
