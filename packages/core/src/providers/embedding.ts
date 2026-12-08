import { createHash } from "node:crypto";
import {
  type CoreConfig,
  coreConfigToRuntimeSettings,
  DEFAULT_EMBEDDING_ENDPOINTS,
  DEFAULT_EMBEDDING_MODELS,
  type RuntimeSettings,
} from "../config.js";

export type EmbeddingTaskType = "document" | "query";

export interface EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number;
  embedBatch(texts: string[], taskType?: EmbeddingTaskType): Promise<number[][]>;
}

function l2Normalize(vec: number[]): number[] {
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

function resizeVector(vec: number[], targetDim: number): number[] {
  if (vec.length === targetDim) return l2Normalize(vec);
  if (vec.length > targetDim) return l2Normalize(vec.slice(0, targetDim));
  const padded = new Array<number>(targetDim).fill(0);
  for (let i = 0; i < vec.length; i++) padded[i] = vec[i];
  return l2Normalize(padded);
}

function resolveEndpoint(baseUrl: string, suffix: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (!clean) return suffix;
  if (clean.endsWith(suffix)) return clean;
  return `${clean}${suffix}`;
}

export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly name = "mock";
  readonly dimensions: number;

  constructor(dimensions = 1024) {
    this.dimensions = dimensions;
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const vec = new Array<number>(this.dimensions).fill(0);
      const normalized = text.toLowerCase().trim();
      if (!normalized) return vec;

      const tokens = normalized
        .split(/[\s/_,.:;!?()[\]{}<>|"'`-]+/)
        .filter(Boolean);
      const features = new Set<string>(tokens);
      for (const tok of tokens) {
        if (tok.length >= 3) {
          for (let i = 0; i <= tok.length - 3; i++) {
            features.add(tok.slice(i, i + 3));
          }
        }
      }

      for (const feat of features) {
        const digest = createHash("sha256").update(feat).digest();
        const idx = digest.readUInt32BE(0) % this.dimensions;
        const sign = (digest[4] & 1) === 0 ? 1 : -1;
        vec[idx] += sign;
      }
      return l2Normalize(vec);
    });
  }
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly name = "gemini";
  readonly dimensions: number;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;

  constructor(
    apiKey: string,
    model: string,
    dimensions = 1024,
    baseUrl = DEFAULT_EMBEDDING_ENDPOINTS.gemini,
  ) {
    this.apiKey = apiKey;
    this.model = model || DEFAULT_EMBEDDING_MODELS.gemini;
    this.dimensions = dimensions;
    this.baseUrl = (baseUrl || DEFAULT_EMBEDDING_ENDPOINTS.gemini).replace(
      /\/+$/,
      "",
    );
  }

  async embedBatch(
    texts: string[],
    taskType: EmbeddingTaskType = "document",
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    const geminiTask =
      taskType === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT";
    const modelPath = this.model.startsWith("models/")
      ? this.model
      : `models/${this.model}`;

    const res = await fetch(
      `${this.baseUrl}/${modelPath}:batchEmbedContents?key=${encodeURIComponent(this.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model: modelPath,
            taskType: geminiTask,
            outputDimensionality: this.dimensions,
            content: {
              parts: [{ text: text || " " }],
            },
          })),
        }),
        signal: AbortSignal.timeout(20000),
      },
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Gemini embedding failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      embeddings?: Array<{ values: number[] }>;
    };
    if (!data.embeddings || data.embeddings.length !== texts.length) {
      throw new Error("Gemini embedding returned unexpected vector count");
    }

    return data.embeddings.map((e) => resizeVector(e.values, this.dimensions));
  }
}

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly endpoint: string;
  private readonly sendDimensions: boolean;

  constructor(
    apiKey: string,
    model: string,
    dimensions = 1024,
    baseUrl = DEFAULT_EMBEDDING_ENDPOINTS.openai,
    providerLabel = "openai",
    sendDimensions = providerLabel === "openai",
  ) {
    this.name = providerLabel;
    this.apiKey = apiKey;
    this.model = model || DEFAULT_EMBEDDING_MODELS.openai;
    this.dimensions = dimensions;
    this.sendDimensions = sendDimensions;
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_EMBEDDING_ENDPOINTS.openai,
      "/embeddings",
    );
  }

  private async requestEmbeddings(
    texts: string[],
    includeDimensions: boolean,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const payload: Record<string, unknown> = {
      model: this.model,
      input: texts.map((t) => t || " "),
    };
    if (includeDimensions) {
      payload.dimensions = this.dimensions;
    }

    return fetch(this.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    let res = await this.requestEmbeddings(texts, this.sendDimensions);

    if (!res.ok && res.status === 400 && this.sendDimensions) {
      const errPreview = await res.text().catch(() => "");
      if (errPreview.toLowerCase().includes("dimensions")) {
        res = await this.requestEmbeddings(texts, false);
      } else {
        throw new Error(
          `${this.name} embedding failed (${res.status}): ${errPreview.slice(0, 300)}`,
        );
      }
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `${this.name} embedding failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      data?: Array<{ index: number; embedding: number[] }>;
    };
    if (!data.data) {
      throw new Error(`${this.name} embedding returned empty data`);
    }

    return data.data
      .sort((a, b) => a.index - b.index)
      .map((item) => resizeVector(item.embedding, this.dimensions));
  }
}

export class VoyageEmbeddingProvider implements EmbeddingProvider {
  readonly name = "voyage";
  readonly dimensions: number;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly endpoint: string;

  constructor(
    apiKey: string,
    model: string,
    dimensions = 1024,
    baseUrl = DEFAULT_EMBEDDING_ENDPOINTS.voyage,
  ) {
    this.apiKey = apiKey;
    this.model = model || DEFAULT_EMBEDDING_MODELS.voyage;
    this.dimensions = dimensions;
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_EMBEDDING_ENDPOINTS.voyage,
      "/embeddings",
    );
  }

  private async requestVoyage(
    texts: string[],
    taskType: EmbeddingTaskType,
    includeOutputDimension: boolean,
  ): Promise<Response> {
    const payload: Record<string, unknown> = {
      model: this.model,
      input: texts.map((t) => t || " "),
      input_type: taskType === "query" ? "query" : "document",
    };
    if (includeOutputDimension) {
      payload.output_dimension = this.dimensions;
    }

    return fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
  }

  async embedBatch(
    texts: string[],
    taskType: EmbeddingTaskType = "document",
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    let res = await this.requestVoyage(texts, taskType, true);

    // Older Voyage models do not support output_dimension; retry cleanly without it
    if (!res.ok && res.status === 400) {
      const errPreview = await res.text().catch(() => "");
      if (errPreview.toLowerCase().includes("output_dimension")) {
        res = await this.requestVoyage(texts, taskType, false);
      } else {
        throw new Error(
          `Voyage embedding failed (${res.status}): ${errPreview.slice(0, 300)}`,
        );
      }
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Voyage embedding failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      data?: Array<{ index: number; embedding: number[] }>;
    };
    if (!data.data) {
      throw new Error("Voyage embedding returned empty data");
    }

    return data.data
      .sort((a, b) => a.index - b.index)
      .map((item) => resizeVector(item.embedding, this.dimensions));
  }
}

export class JinaEmbeddingProvider implements EmbeddingProvider {
  readonly name = "jina";
  readonly dimensions: number;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly endpoint: string;

  constructor(
    apiKey: string,
    model: string,
    dimensions = 1024,
    baseUrl = DEFAULT_EMBEDDING_ENDPOINTS.jina,
  ) {
    this.apiKey = apiKey;
    this.model = model || DEFAULT_EMBEDDING_MODELS.jina;
    this.dimensions = dimensions;
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_EMBEDDING_ENDPOINTS.jina,
      "/embeddings",
    );
  }

  async embedBatch(
    texts: string[],
    taskType: EmbeddingTaskType = "document",
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        task: taskType === "query" ? "retrieval.query" : "retrieval.passage",
        dimensions: this.dimensions,
        normalized: true,
        input: texts.map((t) => t || " "),
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Jina embedding failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      data?: Array<{ index: number; embedding: number[] }>;
    };
    if (!data.data) {
      throw new Error("Jina embedding returned empty data");
    }

    return data.data
      .sort((a, b) => a.index - b.index)
      .map((item) => resizeVector(item.embedding, this.dimensions));
  }
}

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly name = "ollama";
  readonly dimensions: number;
  private readonly endpoint: string;
  private readonly model: string;

  constructor(
    baseUrl: string,
    model: string,
    dimensions = 1024,
  ) {
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_EMBEDDING_ENDPOINTS.ollama,
      "/api/embed",
    );
    this.model = model || DEFAULT_EMBEDDING_MODELS.ollama;
    this.dimensions = dimensions;
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        input: texts.map((t) => t || " "),
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Ollama embedding failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as { embeddings?: number[][] };
    if (!data.embeddings || data.embeddings.length !== texts.length) {
      throw new Error("Ollama embedding returned unexpected vector count");
    }

    return data.embeddings.map((v) => resizeVector(v, this.dimensions));
  }
}

export function createEmbeddingProviderFromSettings(
  settings: RuntimeSettings,
  options: { strict?: boolean } = {},
): EmbeddingProvider {
  const {
    embeddingProvider,
    embeddingApiKey,
    embeddingModel,
    embeddingBaseUrl,
    embeddingDimensions,
  } = settings;

  const missingKey = (label: string) => {
    if (options.strict) {
      throw new Error(`${label} API 키가 설정되지 않았습니다.`);
    }
    console.warn(
      `[embedding] ${label} API key not set — falling back to mock embedding provider.`,
    );
    return new MockEmbeddingProvider(embeddingDimensions);
  };

  switch (embeddingProvider) {
    case "gemini":
      if (!embeddingApiKey) return missingKey("Gemini");
      return new GeminiEmbeddingProvider(
        embeddingApiKey,
        embeddingModel,
        embeddingDimensions,
        embeddingBaseUrl,
      );
    case "openai":
      if (!embeddingApiKey) return missingKey("OpenAI");
      return new OpenAIEmbeddingProvider(
        embeddingApiKey,
        embeddingModel,
        embeddingDimensions,
        embeddingBaseUrl,
        "openai",
      );
    case "jina":
      if (!embeddingApiKey) return missingKey("Jina");
      return new JinaEmbeddingProvider(
        embeddingApiKey,
        embeddingModel,
        embeddingDimensions,
        embeddingBaseUrl,
      );
    case "voyage":
      if (!embeddingApiKey) return missingKey("Voyage");
      return new VoyageEmbeddingProvider(
        embeddingApiKey,
        embeddingModel,
        embeddingDimensions,
        embeddingBaseUrl,
      );
    case "ollama":
      return new OllamaEmbeddingProvider(
        embeddingBaseUrl,
        embeddingModel,
        embeddingDimensions,
      );
    case "custom":
      if (!embeddingBaseUrl) {
        if (options.strict) {
          throw new Error("Custom embedding Endpoint URL을 입력해주세요.");
        }
        return new MockEmbeddingProvider(embeddingDimensions);
      }
      return new OpenAIEmbeddingProvider(
        embeddingApiKey,
        embeddingModel,
        embeddingDimensions,
        embeddingBaseUrl,
        "custom",
      );
    case "mock":
    default:
      return new MockEmbeddingProvider(embeddingDimensions);
  }
}

export function createEmbeddingProvider(config: CoreConfig): EmbeddingProvider {
  return createEmbeddingProviderFromSettings(
    coreConfigToRuntimeSettings(config),
  );
}
