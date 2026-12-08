import {
  type CoreConfig,
  coreConfigToRuntimeSettings,
  DEFAULT_RERANK_ENDPOINTS,
  DEFAULT_RERANK_MODELS,
  type RuntimeSettings,
} from "../config.js";

export interface RerankDocument {
  id: string;
  text: string;
}

export interface RerankItem {
  id: string;
  index: number;
  score: number;
}

export interface RerankerProvider {
  readonly name: string;
  rerank(
    query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]>;
}

function resolveEndpoint(baseUrl: string, suffix: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (!clean) return suffix;
  if (clean.endsWith(suffix)) return clean;
  return `${clean}${suffix}`;
}

export class NoopRerankerProvider implements RerankerProvider {
  readonly name = "none";

  async rerank(
    _query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]> {
    return documents.slice(0, topN).map((doc, idx) => ({
      id: doc.id,
      index: idx,
      score: 1 / (idx + 1),
    }));
  }
}

export class JinaRerankerProvider implements RerankerProvider {
  readonly name: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly endpoint: string;

  constructor(
    apiKey: string,
    model: string,
    baseUrl = DEFAULT_RERANK_ENDPOINTS.jina,
    providerLabel = "jina",
  ) {
    this.name = providerLabel;
    this.apiKey = apiKey;
    this.model = model || DEFAULT_RERANK_MODELS.jina;
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_RERANK_ENDPOINTS.jina,
      "/rerank",
    );
  }

  async rerank(
    query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]> {
    if (documents.length === 0) return [];
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: this.model,
        query,
        top_n: Math.min(topN, documents.length),
        documents: documents.map((d) => d.text),
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `${this.name} rerank failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      results?: Array<{
        index: number;
        relevance_score?: number;
        score?: number;
      }>;
      data?: Array<{
        index: number;
        relevance_score?: number;
        score?: number;
      }>;
    };

    const items = data.results ?? data.data ?? [];
    return items.map((item) => ({
      id: documents[item.index].id,
      index: item.index,
      score: item.relevance_score ?? item.score ?? 0,
    }));
  }
}

export class VoyageRerankerProvider implements RerankerProvider {
  readonly name = "voyage";
  private readonly apiKey: string;
  private readonly model: string;
  private readonly endpoint: string;

  constructor(
    apiKey: string,
    model: string,
    baseUrl = DEFAULT_RERANK_ENDPOINTS.voyage,
  ) {
    this.apiKey = apiKey;
    this.model = model || DEFAULT_RERANK_MODELS.voyage;
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_RERANK_ENDPOINTS.voyage,
      "/rerank",
    );
  }

  async rerank(
    query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]> {
    if (documents.length === 0) return [];
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        query,
        top_k: Math.min(topN, documents.length),
        documents: documents.map((d) => d.text),
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Voyage rerank failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      data?: Array<{ index: number; relevance_score: number }>;
      results?: Array<{ index: number; relevance_score: number }>;
    };

    const items = data.data ?? data.results ?? [];
    return items.map((item) => ({
      id: documents[item.index].id,
      index: item.index,
      score: item.relevance_score,
    }));
  }
}

export class CohereRerankerProvider implements RerankerProvider {
  readonly name = "cohere";
  private readonly apiKey: string;
  private readonly model: string;
  private readonly endpoint: string;

  constructor(
    apiKey: string,
    model: string,
    baseUrl = DEFAULT_RERANK_ENDPOINTS.cohere,
  ) {
    this.apiKey = apiKey;
    this.model = model || DEFAULT_RERANK_MODELS.cohere;
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_RERANK_ENDPOINTS.cohere,
      "/rerank",
    );
  }

  async rerank(
    query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]> {
    if (documents.length === 0) return [];
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        query,
        top_n: Math.min(topN, documents.length),
        documents: documents.map((d) => d.text),
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Cohere rerank failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      results?: Array<{ index: number; relevance_score: number }>;
    };

    return (data.results ?? []).map((item) => ({
      id: documents[item.index].id,
      index: item.index,
      score: item.relevance_score,
    }));
  }
}

export class TeiRerankerProvider implements RerankerProvider {
  readonly name = "tei";
  private readonly endpoint: string;
  private readonly apiKey: string;

  constructor(baseUrl: string, apiKey = "") {
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_RERANK_ENDPOINTS.tei,
      "/rerank",
    );
    this.apiKey = apiKey;
  }

  async rerank(
    query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]> {
    if (documents.length === 0) return [];
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query,
        texts: documents.map((d) => d.text),
        truncate: true,
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `TEI rerank failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as Array<{ index: number; score: number }>;
    return data
      .sort((a, b) => b.score - a.score)
      .slice(0, topN)
      .map((item) => ({
        id: documents[item.index].id,
        index: item.index,
        score: item.score,
      }));
  }
}

export function createRerankerProviderFromSettings(
  settings: RuntimeSettings,
  options: { strict?: boolean } = {},
): RerankerProvider {
  const { rerankerProvider, rerankerApiKey, rerankerModel, rerankerBaseUrl } =
    settings;

  const missingKey = (label: string) => {
    if (options.strict) {
      throw new Error(`${label} API 키가 설정되지 않았습니다.`);
    }
    console.warn(
      `[rerank] ${label} API key not set — falling back to noop reranker.`,
    );
    return new NoopRerankerProvider();
  };

  switch (rerankerProvider) {
    case "jina":
      if (!rerankerApiKey) return missingKey("Jina");
      return new JinaRerankerProvider(
        rerankerApiKey,
        rerankerModel,
        rerankerBaseUrl,
        "jina",
      );
    case "voyage":
      if (!rerankerApiKey) return missingKey("Voyage");
      return new VoyageRerankerProvider(
        rerankerApiKey,
        rerankerModel,
        rerankerBaseUrl,
      );
    case "cohere":
      if (!rerankerApiKey) return missingKey("Cohere");
      return new CohereRerankerProvider(
        rerankerApiKey,
        rerankerModel,
        rerankerBaseUrl,
      );
    case "tei":
      return new TeiRerankerProvider(rerankerBaseUrl, rerankerApiKey);
    case "custom":
      if (!rerankerBaseUrl) {
        if (options.strict) {
          throw new Error("Custom rerank Endpoint URL을 입력해주세요.");
        }
        return new NoopRerankerProvider();
      }
      return new JinaRerankerProvider(
        rerankerApiKey,
        rerankerModel,
        rerankerBaseUrl,
        "custom",
      );
    case "none":
    default:
      return new NoopRerankerProvider();
  }
}

export function createRerankerProvider(config: CoreConfig): RerankerProvider {
  return createRerankerProviderFromSettings(
    coreConfigToRuntimeSettings(config),
  );
}
