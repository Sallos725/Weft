import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  type CoreConfig,
  coreConfigToRuntimeSettings,
  type MaskedRuntimeSettings,
  maskSecret,
  type RuntimeSettings,
  type RuntimeSettingsPatch,
} from "../config.js";
import type { Database } from "../db/client.js";
import { appSettings } from "../db/schema.js";
import { UrlIngestorRouter } from "../ingestors/router.js";
import {
  createEmbeddingProviderFromSettings,
  type EmbeddingProvider,
} from "../providers/embedding.js";
import {
  createLlmProviderFromSettings,
  extractJsonObject,
  type LlmProvider,
} from "../providers/llm.js";
import {
  createRerankerProviderFromSettings,
  type RerankerProvider,
} from "../providers/rerank.js";

const SETTINGS_KEY = "runtime_config";

export const runtimeSettingsPatchSchema = z.object({
  embeddingProvider: z
    .enum(["gemini", "openai", "jina", "voyage", "ollama", "custom", "mock"])
    .optional(),
  embeddingModel: z.string().optional(),
  embeddingBaseUrl: z.string().optional(),
  embeddingApiKey: z.string().optional(),
  embeddingDimensions: z.number().int().min(64).max(4096).optional(),

  rerankerProvider: z
    .enum(["jina", "voyage", "cohere", "tei", "custom", "none"])
    .optional(),
  rerankerModel: z.string().optional(),
  rerankerBaseUrl: z.string().optional(),
  rerankerApiKey: z.string().optional(),

  githubToken: z.string().optional(),
  webReaderFallbackUrl: z.string().optional(),
  webReaderApiKey: z.string().optional(),

  llmProvider: z.enum(["none", "gemini", "openai", "ollama", "custom"]).optional(),
  llmModel: z.string().optional(),
  llmBaseUrl: z.string().optional(),
  llmApiKey: z.string().optional(),
  autoEnrichOnInbox: z.boolean().optional(),
});

export interface ProviderTestResult {
  ok: boolean;
  provider: string;
  latencyMs: number;
  detail: string;
  error?: string;
}

export class RuntimeSettingsManager {
  private readonly db: Database;
  private readonly envDefaults: RuntimeSettings;
  private current: RuntimeSettings;
  private updatedAt: string | null = null;

  private embeddingProvider: EmbeddingProvider;
  private rerankerProvider: RerankerProvider;
  private llmProvider: LlmProvider | null;
  private ingestor: UrlIngestorRouter;

  constructor(db: Database, coreConfig: CoreConfig) {
    this.db = db;
    this.envDefaults = coreConfigToRuntimeSettings(coreConfig);
    this.current = { ...this.envDefaults };
    this.embeddingProvider = createEmbeddingProviderFromSettings(this.current);
    this.rerankerProvider = createRerankerProviderFromSettings(this.current);
    this.llmProvider = createLlmProviderFromSettings(this.current);
    this.ingestor = this.buildIngestor(this.current);
  }

  private buildIngestor(s: RuntimeSettings): UrlIngestorRouter {
    return new UrlIngestorRouter({
      githubToken: s.githubToken || undefined,
      webReaderFallbackUrl: s.webReaderFallbackUrl || undefined,
      webReaderApiKey: s.webReaderApiKey || undefined,
    });
  }

  private rebuildProviders(): void {
    this.embeddingProvider = createEmbeddingProviderFromSettings(this.current);
    this.rerankerProvider = createRerankerProviderFromSettings(this.current);
    this.llmProvider = createLlmProviderFromSettings(this.current);
    this.ingestor = this.buildIngestor(this.current);
  }

  async loadFromDb(): Promise<void> {
    const rows = await this.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, SETTINGS_KEY))
      .limit(1);

    const row = rows[0];
    if (!row) return;

    const stored = runtimeSettingsPatchSchema.safeParse(row.value);
    if (!stored.success) return;

    this.current = this.mergeSettings(this.envDefaults, stored.data);
    this.updatedAt = row.updatedAt.toISOString();
    this.rebuildProviders();
  }

  private mergeSettings(
    base: RuntimeSettings,
    patch: RuntimeSettingsPatch,
  ): RuntimeSettings {
    return {
      embeddingProvider: patch.embeddingProvider ?? base.embeddingProvider,
      embeddingModel: patch.embeddingModel ?? base.embeddingModel,
      embeddingBaseUrl: patch.embeddingBaseUrl ?? base.embeddingBaseUrl,
      embeddingApiKey:
        patch.embeddingApiKey !== undefined
          ? patch.embeddingApiKey.trim()
          : base.embeddingApiKey,
      embeddingDimensions:
        patch.embeddingDimensions ?? base.embeddingDimensions,

      rerankerProvider: patch.rerankerProvider ?? base.rerankerProvider,
      rerankerModel: patch.rerankerModel ?? base.rerankerModel,
      rerankerBaseUrl: patch.rerankerBaseUrl ?? base.rerankerBaseUrl,
      rerankerApiKey:
        patch.rerankerApiKey !== undefined
          ? patch.rerankerApiKey.trim()
          : base.rerankerApiKey,

      githubToken:
        patch.githubToken !== undefined
          ? patch.githubToken.trim()
          : base.githubToken,
      webReaderFallbackUrl:
        patch.webReaderFallbackUrl !== undefined
          ? patch.webReaderFallbackUrl.trim()
          : base.webReaderFallbackUrl,
      webReaderApiKey:
        patch.webReaderApiKey !== undefined
          ? patch.webReaderApiKey.trim()
          : base.webReaderApiKey,

      llmProvider: patch.llmProvider ?? base.llmProvider,
      llmModel: patch.llmModel ?? base.llmModel,
      llmBaseUrl: patch.llmBaseUrl ?? base.llmBaseUrl,
      llmApiKey:
        patch.llmApiKey !== undefined
          ? patch.llmApiKey.trim()
          : base.llmApiKey,
      autoEnrichOnInbox: patch.autoEnrichOnInbox ?? base.autoEnrichOnInbox,
    };
  }

  getSettings(): RuntimeSettings {
    return { ...this.current };
  }

  getMaskedSettings(): MaskedRuntimeSettings {
    const s = this.current;
    return {
      embeddingProvider: s.embeddingProvider,
      embeddingModel: s.embeddingModel,
      embeddingBaseUrl: s.embeddingBaseUrl,
      embeddingDimensions: s.embeddingDimensions,
      hasEmbeddingApiKey: Boolean(s.embeddingApiKey),
      embeddingApiKeyPreview: maskSecret(s.embeddingApiKey),

      rerankerProvider: s.rerankerProvider,
      rerankerModel: s.rerankerModel,
      rerankerBaseUrl: s.rerankerBaseUrl,
      hasRerankerApiKey: Boolean(s.rerankerApiKey),
      rerankerApiKeyPreview: maskSecret(s.rerankerApiKey),

      hasGithubToken: Boolean(s.githubToken),
      githubTokenPreview: maskSecret(s.githubToken),
      webReaderFallbackUrl: s.webReaderFallbackUrl,
      hasWebReaderApiKey: Boolean(s.webReaderApiKey),
      webReaderApiKeyPreview: maskSecret(s.webReaderApiKey),

      llmProvider: s.llmProvider,
      llmModel: s.llmModel,
      llmBaseUrl: s.llmBaseUrl,
      hasLlmApiKey: Boolean(s.llmApiKey),
      llmApiKeyPreview: maskSecret(s.llmApiKey),
      autoEnrichOnInbox: s.autoEnrichOnInbox,

      activeEmbeddingProvider: this.embeddingProvider.name,
      activeRerankerProvider: this.rerankerProvider.name,
      activeLlmProvider: this.llmProvider?.name ?? "none",
      updatedAt: this.updatedAt,
    };
  }

  getEmbeddingProvider(): EmbeddingProvider {
    return this.embeddingProvider;
  }

  getRerankerProvider(): RerankerProvider {
    return this.rerankerProvider;
  }

  getLlmProvider(): LlmProvider | null {
    return this.llmProvider;
  }

  isAutoEnrichEnabled(): boolean {
    return this.current.autoEnrichOnInbox && this.llmProvider !== null;
  }

  getIngestor(): UrlIngestorRouter {
    return this.ingestor;
  }

  async updateSettings(
    rawPatch: RuntimeSettingsPatch,
  ): Promise<MaskedRuntimeSettings> {
    const patch = runtimeSettingsPatchSchema.parse(rawPatch);
    this.current = this.mergeSettings(this.current, patch);

    const now = new Date();
    await this.db
      .insert(appSettings)
      .values({
        key: SETTINGS_KEY,
        value: this.current as unknown as Record<string, unknown>,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: {
          value: this.current as unknown as Record<string, unknown>,
          updatedAt: now,
        },
      });

    this.updatedAt = now.toISOString();
    this.rebuildProviders();
    return this.getMaskedSettings();
  }

  async testEmbedding(
    override?: RuntimeSettingsPatch,
  ): Promise<ProviderTestResult> {
    const candidate = override
      ? this.mergeSettings(this.current, runtimeSettingsPatchSchema.parse(override))
      : this.current;
    const started = Date.now();
    try {
      const provider = createEmbeddingProviderFromSettings(candidate, {
        strict: true,
      });
      const [vec] = await provider.embedBatch(
        ["Semantic hybrid search and knowledge graph for developer references"],
        "query",
      );
      return {
        ok: true,
        provider: provider.name,
        latencyMs: Date.now() - started,
        detail: `${vec.length}차원 벡터 생성 성공 (${candidate.embeddingModel || provider.name})`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: candidate.embeddingProvider,
        latencyMs: Date.now() - started,
        detail: "임베딩 연결 실패",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async testRerank(
    override?: RuntimeSettingsPatch,
  ): Promise<ProviderTestResult> {
    const candidate = override
      ? this.mergeSettings(this.current, runtimeSettingsPatchSchema.parse(override))
      : this.current;
    const started = Date.now();
    try {
      const provider = createRerankerProviderFromSettings(candidate, {
        strict: true,
      });
      const ranked = await provider.rerank(
        "로컬 벡터 검색과 하이브리드 리랭킹 라이브러리",
        [
          {
            id: "a",
            text: "hybrid-search: combines BM25 lexical matching with dense vector similarity and cross-encoder reranking",
          },
          {
            id: "b",
            text: "postgres-backup: scheduled database dump script for Linux servers",
          },
        ],
        2,
      );
      const top = ranked[0];
      return {
        ok: true,
        provider: provider.name,
        latencyMs: Date.now() - started,
        detail: top
          ? `리랭크 정상 응답 (Top #1=${top.id}, score=${top.score.toFixed(4)})`
          : "리랭크 응답 수신 완료",
      };
    } catch (err) {
      return {
        ok: false,
        provider: candidate.rerankerProvider,
        latencyMs: Date.now() - started,
        detail: "리랭커 연결 실패",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async testLlm(
    override?: RuntimeSettingsPatch,
  ): Promise<ProviderTestResult> {
    const candidate = override
      ? this.mergeSettings(
          this.current,
          runtimeSettingsPatchSchema.parse(override),
        )
      : this.current;
    const started = Date.now();
    try {
      const provider = createLlmProviderFromSettings(candidate, {
        strict: true,
      });
      if (!provider) {
        throw new Error("LLM 프로바이더가 비활성화되어 있습니다.");
      }
      const raw = await provider.completeJson(
        'Respond strictly with JSON: {"status":"ok","lang":"ko"}',
        "Ping test for Weft knowledge enrichment.",
      );
      const parsed = extractJsonObject(raw);
      return {
        ok: true,
        provider: provider.name,
        latencyMs: Date.now() - started,
        detail: `JSON 구조화 응답 정상 (${provider.model}, keys: ${Object.keys(parsed).join(", ")})`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: candidate.llmProvider,
        latencyMs: Date.now() - started,
        detail: "LLM 연결 실패",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
