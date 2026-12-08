export type EmbeddingProviderType = "gemini" | "openai" | "ollama" | "mock";
export type RerankerProviderType = "jina" | "cohere" | "tei" | "none";

export interface CoreConfig {
  databaseUrl: string;
  githubToken?: string;
  webReaderFallbackUrl?: string;
  webReaderApiKey?: string;
  embeddingProvider: EmbeddingProviderType;
  embeddingDimensions: number;
  geminiApiKey?: string;
  geminiEmbeddingModel: string;
  openaiApiKey?: string;
  openaiEmbeddingModel: string;
  ollamaBaseUrl: string;
  ollamaEmbeddingModel: string;
  rerankerProvider: RerankerProviderType;
  jinaApiKey?: string;
  jinaRerankModel: string;
  cohereApiKey?: string;
  cohereRerankModel: string;
  teiRerankUrl: string;
}

function parseProvider<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase() as T;
  return allowed.includes(normalized) ? normalized : fallback;
}

export function loadCoreConfig(
  env: Record<string, string | undefined> = process.env,
): CoreConfig {
  const embeddingDimensions = Number.parseInt(
    env.EMBEDDING_DIMENSIONS ?? "1024",
    10,
  );

  return {
    databaseUrl:
      env.DATABASE_URL ??
      "postgres://repo_sub:repo_sub_password@localhost:5432/repo_subscriber",
    githubToken: env.GITHUB_TOKEN || undefined,
    webReaderFallbackUrl: env.WEB_READER_FALLBACK_URL || undefined,
    webReaderApiKey: env.WEB_READER_API_KEY || undefined,
    embeddingProvider: parseProvider(
      env.EMBEDDING_PROVIDER,
      ["gemini", "openai", "ollama", "mock"] as const,
      "gemini",
    ),
    embeddingDimensions:
      Number.isFinite(embeddingDimensions) && embeddingDimensions > 0
        ? embeddingDimensions
        : 1024,
    geminiApiKey: env.GEMINI_API_KEY || undefined,
    geminiEmbeddingModel: env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001",
    openaiApiKey: env.OPENAI_API_KEY || undefined,
    openaiEmbeddingModel: env.OPENAI_EMBEDDING_MODEL ?? "text-embedding-3-small",
    ollamaBaseUrl: env.OLLAMA_BASE_URL ?? "http://localhost:11434",
    ollamaEmbeddingModel: env.OLLAMA_EMBEDDING_MODEL ?? "bge-m3",
    rerankerProvider: parseProvider(
      env.RERANKER_PROVIDER,
      ["jina", "cohere", "tei", "none"] as const,
      "jina",
    ),
    jinaApiKey: env.JINA_API_KEY || undefined,
    jinaRerankModel:
      env.JINA_RERANK_MODEL ?? "jina-reranker-v2-base-multilingual",
    cohereApiKey: env.COHERE_API_KEY || undefined,
    cohereRerankModel: env.COHERE_RERANK_MODEL ?? "rerank-v3.5",
    teiRerankUrl: env.TEI_RERANK_URL ?? "http://localhost:8081",
  };
}
