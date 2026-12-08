import type { CoreConfig } from "../config.js";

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
  readonly name = "jina";
  private readonly apiKey: string;
  private readonly model: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async rerank(
    query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]> {
    if (documents.length === 0) return [];
    const res = await fetch("https://api.jina.ai/v1/rerank", {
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
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Jina rerank failed (${res.status}): ${errBody.slice(0, 300)}`,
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

export class CohereRerankerProvider implements RerankerProvider {
  readonly name = "cohere";
  private readonly apiKey: string;
  private readonly model: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async rerank(
    query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]> {
    if (documents.length === 0) return [];
    const res = await fetch("https://api.cohere.com/v2/rerank", {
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

/**
 * Local HuggingFace Text Embeddings Inference (TEI) reranker (e.g. BAAI/bge-reranker-v2-m3).
 */
export class TeiRerankerProvider implements RerankerProvider {
  readonly name = "tei";
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async rerank(
    query: string,
    documents: RerankDocument[],
    topN: number,
  ): Promise<RerankItem[]> {
    if (documents.length === 0) return [];
    const res = await fetch(`${this.baseUrl}/rerank`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        texts: documents.map((d) => d.text),
        truncate: true,
      }),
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

export function createRerankerProvider(config: CoreConfig): RerankerProvider {
  switch (config.rerankerProvider) {
    case "jina":
      if (!config.jinaApiKey) {
        console.warn(
          "[rerank] JINA_API_KEY not set — falling back to noop reranker.",
        );
        return new NoopRerankerProvider();
      }
      return new JinaRerankerProvider(config.jinaApiKey, config.jinaRerankModel);
    case "cohere":
      if (!config.cohereApiKey) {
        console.warn(
          "[rerank] COHERE_API_KEY not set — falling back to noop reranker.",
        );
        return new NoopRerankerProvider();
      }
      return new CohereRerankerProvider(
        config.cohereApiKey,
        config.cohereRerankModel,
      );
    case "tei":
      return new TeiRerankerProvider(config.teiRerankUrl);
    case "none":
    default:
      return new NoopRerankerProvider();
  }
}
