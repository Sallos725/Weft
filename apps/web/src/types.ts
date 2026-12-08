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

export type EmbeddingProviderType =
  | "gemini"
  | "openai"
  | "jina"
  | "voyage"
  | "ollama"
  | "custom"
  | "mock";

export type RerankerProviderType =
  | "jina"
  | "voyage"
  | "cohere"
  | "tei"
  | "custom"
  | "none";

export type LlmProviderType =
  | "none"
  | "gemini"
  | "openai"
  | "ollama"
  | "custom";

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
  doi?: string;
  openReviewId?: string;
  semanticScholarId?: string;
  authors?: string[];
  pdfUrl?: string;
  publishedAt?: string;
  year?: number;
  venue?: string;
  citationCount?: number;
  bibtex?: string;
  fileId?: string;
  fileName?: string;
  fileSize?: number;
  pageCount?: number;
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
  embeddingModel: string;
  rerankerProvider: string;
  rerankerModel: string;
  llmProvider: string;
  llmModel: string;
  autoEnrichOnInbox: boolean;
  readerFallbackEnabled: boolean;
  authEnabled: boolean;
}

export interface MaskedRuntimeSettings {
  embeddingProvider: EmbeddingProviderType;
  embeddingModel: string;
  embeddingBaseUrl: string;
  embeddingDimensions: number;
  hasEmbeddingApiKey: boolean;
  embeddingApiKeyPreview: string;

  rerankerProvider: RerankerProviderType;
  rerankerModel: string;
  rerankerBaseUrl: string;
  hasRerankerApiKey: boolean;
  rerankerApiKeyPreview: string;

  hasGithubToken: boolean;
  githubTokenPreview: string;
  webReaderFallbackUrl: string;
  hasWebReaderApiKey: boolean;
  webReaderApiKeyPreview: string;

  llmProvider: LlmProviderType;
  llmModel: string;
  llmBaseUrl: string;
  hasLlmApiKey: boolean;
  llmApiKeyPreview: string;
  autoEnrichOnInbox: boolean;

  activeEmbeddingProvider: string;
  activeRerankerProvider: string;
  activeLlmProvider: string;
  updatedAt: string | null;
}

export interface RuntimeSettingsPatch {
  embeddingProvider?: EmbeddingProviderType;
  embeddingModel?: string;
  embeddingBaseUrl?: string;
  embeddingApiKey?: string;
  embeddingDimensions?: number;
  rerankerProvider?: RerankerProviderType;
  rerankerModel?: string;
  rerankerBaseUrl?: string;
  rerankerApiKey?: string;
  githubToken?: string;
  webReaderFallbackUrl?: string;
  webReaderApiKey?: string;
  llmProvider?: LlmProviderType;
  llmModel?: string;
  llmBaseUrl?: string;
  llmApiKey?: string;
  autoEnrichOnInbox?: boolean;
}

export interface ProviderTestResult {
  ok: boolean;
  provider: string;
  latencyMs: number;
  detail: string;
  error?: string;
}

export interface ReindexResult {
  total: number;
  reindexed: number;
  failed: number;
  provider: string;
  durationMs: number;
}
