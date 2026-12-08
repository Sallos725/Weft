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

export interface CoreConfig {
  databaseUrl: string;
  githubToken?: string;
  webReaderFallbackUrl?: string;
  webReaderApiKey?: string;
  embeddingProvider: EmbeddingProviderType;
  embeddingDimensions: number;
  embeddingModel?: string;
  embeddingBaseUrl?: string;
  embeddingApiKey?: string;
  geminiApiKey?: string;
  geminiEmbeddingModel: string;
  openaiApiKey?: string;
  openaiEmbeddingModel: string;
  jinaApiKey?: string;
  jinaEmbeddingModel: string;
  voyageApiKey?: string;
  voyageEmbeddingModel: string;
  voyageRerankModel: string;
  ollamaBaseUrl: string;
  ollamaEmbeddingModel: string;
  rerankerProvider: RerankerProviderType;
  rerankerModel?: string;
  rerankerBaseUrl?: string;
  rerankerApiKey?: string;
  jinaRerankModel: string;
  cohereApiKey?: string;
  cohereRerankModel: string;
  teiRerankUrl: string;
  llmProvider: LlmProviderType;
  llmModel?: string;
  llmBaseUrl?: string;
  llmApiKey?: string;
  autoEnrichOnInbox: boolean;
}

export interface RuntimeSettings {
  embeddingProvider: EmbeddingProviderType;
  embeddingModel: string;
  embeddingBaseUrl: string;
  embeddingApiKey: string;
  embeddingDimensions: number;

  rerankerProvider: RerankerProviderType;
  rerankerModel: string;
  rerankerBaseUrl: string;
  rerankerApiKey: string;

  githubToken: string;
  webReaderFallbackUrl: string;
  webReaderApiKey: string;

  llmProvider: LlmProviderType;
  llmModel: string;
  llmBaseUrl: string;
  llmApiKey: string;
  autoEnrichOnInbox: boolean;
}

export interface RuntimeSettingsPatch {
  embeddingProvider?: EmbeddingProviderType;
  embeddingModel?: string;
  embeddingBaseUrl?: string;
  /** undefined = keep existing, "" = clear key, non-empty = replace */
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

export const DEFAULT_EMBEDDING_ENDPOINTS: Record<EmbeddingProviderType, string> = {
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  openai: "https://api.openai.com/v1/embeddings",
  jina: "https://api.jina.ai/v1/embeddings",
  voyage: "https://api.voyageai.com/v1/embeddings",
  ollama: "http://host.docker.internal:11434",
  custom: "https://api.openai.com/v1/embeddings",
  mock: "",
};

export const DEFAULT_EMBEDDING_MODELS: Record<EmbeddingProviderType, string> = {
  gemini: "gemini-embedding-001",
  openai: "text-embedding-3-small",
  jina: "jina-embeddings-v3",
  voyage: "voyage-3.5",
  ollama: "bge-m3",
  custom: "text-embedding-3-small",
  mock: "deterministic-hash",
};

export const DEFAULT_RERANK_ENDPOINTS: Record<RerankerProviderType, string> = {
  jina: "https://api.jina.ai/v1/rerank",
  voyage: "https://api.voyageai.com/v1/rerank",
  cohere: "https://api.cohere.com/v2/rerank",
  tei: "http://host.docker.internal:8081/rerank",
  custom: "https://api.jina.ai/v1/rerank",
  none: "",
};

export const DEFAULT_RERANK_MODELS: Record<RerankerProviderType, string> = {
  jina: "jina-reranker-v2-base-multilingual",
  voyage: "rerank-2.5",
  cohere: "rerank-v3.5",
  tei: "BAAI/bge-reranker-v2-m3",
  custom: "jina-reranker-v2-base-multilingual",
  none: "",
};

export const DEFAULT_LLM_ENDPOINTS: Record<LlmProviderType, string> = {
  none: "",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  openai: "https://api.openai.com/v1/chat/completions",
  ollama: "http://host.docker.internal:11434",
  custom: "https://openrouter.ai/api/v1/chat/completions",
};

export const DEFAULT_LLM_MODELS: Record<LlmProviderType, string> = {
  none: "",
  gemini: "gemini-2.5-flash",
  openai: "gpt-4.1-mini",
  ollama: "qwen3:8b",
  custom: "google/gemini-2.5-flash",
};

function parseProvider<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase() as T;
  return allowed.includes(normalized) ? normalized : fallback;
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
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
      env.DATABASE_URL ?? "postgres://weft:weft_password@localhost:5432/weft",
    githubToken: env.GITHUB_TOKEN || undefined,
    webReaderFallbackUrl: env.WEB_READER_FALLBACK_URL || undefined,
    webReaderApiKey: env.WEB_READER_API_KEY || undefined,
    embeddingProvider: parseProvider(
      env.EMBEDDING_PROVIDER,
      ["gemini", "openai", "jina", "voyage", "ollama", "custom", "mock"] as const,
      "gemini",
    ),
    embeddingDimensions:
      Number.isFinite(embeddingDimensions) && embeddingDimensions > 0
        ? embeddingDimensions
        : 1024,
    embeddingModel: env.EMBEDDING_MODEL || undefined,
    embeddingBaseUrl: env.EMBEDDING_BASE_URL || undefined,
    embeddingApiKey: env.EMBEDDING_API_KEY || undefined,
    geminiApiKey: env.GEMINI_API_KEY || undefined,
    geminiEmbeddingModel: env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001",
    openaiApiKey: env.OPENAI_API_KEY || undefined,
    openaiEmbeddingModel: env.OPENAI_EMBEDDING_MODEL ?? "text-embedding-3-small",
    jinaApiKey: env.JINA_API_KEY || undefined,
    jinaEmbeddingModel: env.JINA_EMBEDDING_MODEL ?? "jina-embeddings-v3",
    voyageApiKey: env.VOYAGE_API_KEY || undefined,
    voyageEmbeddingModel: env.VOYAGE_EMBEDDING_MODEL ?? "voyage-3.5",
    voyageRerankModel: env.VOYAGE_RERANK_MODEL ?? "rerank-2.5",
    ollamaBaseUrl: env.OLLAMA_BASE_URL ?? "http://localhost:11434",
    ollamaEmbeddingModel: env.OLLAMA_EMBEDDING_MODEL ?? "bge-m3",
    rerankerProvider: parseProvider(
      env.RERANKER_PROVIDER,
      ["jina", "voyage", "cohere", "tei", "custom", "none"] as const,
      "jina",
    ),
    rerankerModel: env.RERANKER_MODEL || undefined,
    rerankerBaseUrl: env.RERANKER_BASE_URL || undefined,
    rerankerApiKey: env.RERANKER_API_KEY || undefined,
    jinaRerankModel:
      env.JINA_RERANK_MODEL ?? "jina-reranker-v2-base-multilingual",
    cohereApiKey: env.COHERE_API_KEY || undefined,
    cohereRerankModel: env.COHERE_RERANK_MODEL ?? "rerank-v3.5",
    teiRerankUrl: env.TEI_RERANK_URL ?? "http://localhost:8081",
    llmProvider: parseProvider(
      env.LLM_PROVIDER,
      ["none", "gemini", "openai", "ollama", "custom"] as const,
      "none",
    ),
    llmModel: env.LLM_MODEL || undefined,
    llmBaseUrl: env.LLM_BASE_URL || undefined,
    llmApiKey: env.LLM_API_KEY || undefined,
    autoEnrichOnInbox: (env.AUTO_ENRICH_ON_INBOX ?? "true").toLowerCase() !== "false",
  };
}

export function coreConfigToRuntimeSettings(config: CoreConfig): RuntimeSettings {
  let embeddingModel = config.embeddingModel ?? "";
  let embeddingBaseUrl = config.embeddingBaseUrl ?? "";
  let embeddingApiKey = config.embeddingApiKey ?? "";

  switch (config.embeddingProvider) {
    case "gemini":
      embeddingModel ||= config.geminiEmbeddingModel;
      embeddingBaseUrl ||= DEFAULT_EMBEDDING_ENDPOINTS.gemini;
      embeddingApiKey ||= config.geminiApiKey ?? "";
      break;
    case "openai":
      embeddingModel ||= config.openaiEmbeddingModel;
      embeddingBaseUrl ||= DEFAULT_EMBEDDING_ENDPOINTS.openai;
      embeddingApiKey ||= config.openaiApiKey ?? "";
      break;
    case "jina":
      embeddingModel ||= config.jinaEmbeddingModel;
      embeddingBaseUrl ||= DEFAULT_EMBEDDING_ENDPOINTS.jina;
      embeddingApiKey ||= config.jinaApiKey ?? "";
      break;
    case "voyage":
      embeddingModel ||= config.voyageEmbeddingModel;
      embeddingBaseUrl ||= DEFAULT_EMBEDDING_ENDPOINTS.voyage;
      embeddingApiKey ||= config.voyageApiKey ?? "";
      break;
    case "ollama":
      embeddingModel ||= config.ollamaEmbeddingModel;
      embeddingBaseUrl ||= config.ollamaBaseUrl;
      break;
    case "custom":
      embeddingModel ||= DEFAULT_EMBEDDING_MODELS.custom;
      embeddingBaseUrl ||= DEFAULT_EMBEDDING_ENDPOINTS.custom;
      break;
    case "mock":
      embeddingModel ||= DEFAULT_EMBEDDING_MODELS.mock;
      embeddingBaseUrl = "";
      break;
  }

  let rerankerModel = config.rerankerModel ?? "";
  let rerankerBaseUrl = config.rerankerBaseUrl ?? "";
  let rerankerApiKey = config.rerankerApiKey ?? "";

  switch (config.rerankerProvider) {
    case "jina":
      rerankerModel ||= config.jinaRerankModel;
      rerankerBaseUrl ||= DEFAULT_RERANK_ENDPOINTS.jina;
      rerankerApiKey ||= config.jinaApiKey ?? "";
      break;
    case "voyage":
      rerankerModel ||= config.voyageRerankModel;
      rerankerBaseUrl ||= DEFAULT_RERANK_ENDPOINTS.voyage;
      rerankerApiKey ||= config.voyageApiKey ?? "";
      break;
    case "cohere":
      rerankerModel ||= config.cohereRerankModel;
      rerankerBaseUrl ||= DEFAULT_RERANK_ENDPOINTS.cohere;
      rerankerApiKey ||= config.cohereApiKey ?? "";
      break;
    case "tei":
      rerankerModel ||= DEFAULT_RERANK_MODELS.tei;
      rerankerBaseUrl ||= config.teiRerankUrl;
      break;
    case "custom":
      rerankerModel ||= DEFAULT_RERANK_MODELS.custom;
      rerankerBaseUrl ||= DEFAULT_RERANK_ENDPOINTS.custom;
      break;
    case "none":
      rerankerModel = "";
      rerankerBaseUrl = "";
      break;
  }

  return {
    embeddingProvider: config.embeddingProvider,
    embeddingModel,
    embeddingBaseUrl,
    embeddingApiKey,
    embeddingDimensions: config.embeddingDimensions,
    rerankerProvider: config.rerankerProvider,
    rerankerModel,
    rerankerBaseUrl,
    rerankerApiKey,
    githubToken: config.githubToken ?? "",
    webReaderFallbackUrl: config.webReaderFallbackUrl ?? "",
    webReaderApiKey: config.webReaderApiKey ?? "",

    llmProvider: config.llmProvider,
    llmModel: config.llmModel ?? DEFAULT_LLM_MODELS[config.llmProvider],
    llmBaseUrl:
      config.llmBaseUrl ??
      (config.llmProvider === "ollama"
        ? config.ollamaBaseUrl
        : DEFAULT_LLM_ENDPOINTS[config.llmProvider]),
    llmApiKey:
      config.llmApiKey ??
      (config.llmProvider === "gemini"
        ? (config.geminiApiKey ?? "")
        : config.llmProvider === "openai"
          ? (config.openaiApiKey ?? "")
          : ""),
    autoEnrichOnInbox: config.autoEnrichOnInbox,
  };
}
