import { createHash } from "node:crypto";
import type { CoreConfig } from "../config.js";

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

/**
 * Deterministic token/trigram-hash embedding provider for tests or offline/no-key mode.
 */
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

      const tokens = normalized.split(/[\s/_,.:;!?()[\]{}<>|"'`-]+/).filter(Boolean);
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

  constructor(apiKey: string, model: string, dimensions = 1024) {
    this.apiKey = apiKey;
    this.model = model;
    this.dimensions = dimensions;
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
      `https://generativelanguage.googleapis.com/v1beta/${modelPath}:batchEmbedContents?key=${encodeURIComponent(this.apiKey)}`,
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
  readonly name = "openai";
  readonly dimensions: number;
  private readonly apiKey: string;
  private readonly model: string;

  constructor(apiKey: string, model: string, dimensions = 1024) {
    this.apiKey = apiKey;
    this.model = model;
    this.dimensions = dimensions;
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        input: texts.map((t) => t || " "),
        dimensions: this.dimensions,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `OpenAI embedding failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      data?: Array<{ index: number; embedding: number[] }>;
    };
    if (!data.data) {
      throw new Error("OpenAI embedding returned empty data");
    }

    return data.data
      .sort((a, b) => a.index - b.index)
      .map((item) => resizeVector(item.embedding, this.dimensions));
  }
}

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly name = "ollama";
  readonly dimensions: number;
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(baseUrl: string, model: string, dimensions = 1024) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.model = model;
    this.dimensions = dimensions;
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch(`${this.baseUrl}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        input: texts.map((t) => t || " "),
      }),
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

export function createEmbeddingProvider(config: CoreConfig): EmbeddingProvider {
  switch (config.embeddingProvider) {
    case "gemini":
      if (!config.geminiApiKey) {
        console.warn(
          "[embedding] GEMINI_API_KEY not set — falling back to mock embedding provider.",
        );
        return new MockEmbeddingProvider(config.embeddingDimensions);
      }
      return new GeminiEmbeddingProvider(
        config.geminiApiKey,
        config.geminiEmbeddingModel,
        config.embeddingDimensions,
      );
    case "openai":
      if (!config.openaiApiKey) {
        console.warn(
          "[embedding] OPENAI_API_KEY not set — falling back to mock embedding provider.",
        );
        return new MockEmbeddingProvider(config.embeddingDimensions);
      }
      return new OpenAIEmbeddingProvider(
        config.openaiApiKey,
        config.openaiEmbeddingModel,
        config.embeddingDimensions,
      );
    case "ollama":
      return new OllamaEmbeddingProvider(
        config.ollamaBaseUrl,
        config.ollamaEmbeddingModel,
        config.embeddingDimensions,
      );
    case "mock":
    default:
      return new MockEmbeddingProvider(config.embeddingDimensions);
  }
}
