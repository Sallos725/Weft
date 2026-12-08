import { describe, expect, it } from "vitest";
import {
  coreConfigToRuntimeSettings,
  loadCoreConfig,
  maskSecret,
} from "../config.js";
import { parseGitHubUrl } from "../github/fetcher.js";
import {
  classifyUrl,
  extractArxivId,
  extractYouTubeId,
  normalizeWebUrl,
} from "../ingestors/router.js";
import {
  createEmbeddingProviderFromSettings,
  MockEmbeddingProvider,
} from "../providers/embedding.js";
import {
  createRerankerProviderFromSettings,
  NoopRerankerProvider,
} from "../providers/rerank.js";
import {
  buildEmbeddingTexts,
  fuseWithRrf,
  serializeForRerank,
} from "../search/rrf.js";

describe("URL classification & normalization", () => {
  it("parses GitHub URLs and owner/repo slugs", () => {
    expect(parseGitHubUrl("https://github.com/shitagaki-lab/see-through")).toEqual(
      {
        owner: "shitagaki-lab",
        name: "see-through",
        fullName: "shitagaki-lab/see-through",
        canonicalUrl: "https://github.com/shitagaki-lab/see-through",
      },
    );

    expect(classifyUrl("tsunehimatoi/psd2live")).toEqual({
      kind: "github_repo",
      canonicalKey: "github:tsunehimatoi/psd2live",
      canonicalUrl: "https://github.com/tsunehimatoi/psd2live",
      githubFullName: "tsunehimatoi/psd2live",
    });
  });

  it("classifies arXiv abs and pdf URLs into paper items", () => {
    expect(extractArxivId("https://arxiv.org/pdf/2501.12345v2.pdf")).toBe(
      "2501.12345v2",
    );
    expect(classifyUrl("https://arxiv.org/abs/2501.12345")).toMatchObject({
      kind: "paper",
      canonicalKey: "arxiv:2501.12345",
      canonicalUrl: "https://arxiv.org/abs/2501.12345",
    });
  });

  it("classifies YouTube watch, short, and youtu.be URLs into video items", () => {
    expect(extractYouTubeId("https://youtu.be/dQw4w9WgXcQ?t=42")).toBe(
      "dQw4w9WgXcQ",
    );
    expect(
      classifyUrl("https://www.youtube.com/watch?v=abc123XYZ&utm_source=x"),
    ).toMatchObject({
      kind: "video",
      canonicalKey: "youtube:abc123XYZ",
      canonicalUrl: "https://www.youtube.com/watch?v=abc123XYZ",
    });
  });

  it("strips tracking query parameters for web articles/bookmarks", () => {
    expect(
      normalizeWebUrl(
        "https://note.com/example/n/12345/?utm_source=twitter&fbclid=xyz#top",
      ),
    ).toBe("https://note.com/example/n/12345");

    expect(classifyUrl("https://note.com/example/n/12345")).toMatchObject({
      kind: "article",
      canonicalKey: "https://note.com/example/n/12345",
    });
  });
});

describe("fuseWithRrf", () => {
  it("boosts items appearing across multiple channels", () => {
    const fused = fuseWithRrf([
      { channel: "lexical", weight: 1.0, ids: ["a", "b", "c"] },
      { channel: "fact_vector", weight: 1.0, ids: ["b", "d", "a"] },
      { channel: "context_vector", weight: 1.2, ids: ["b", "c"] },
    ]);

    expect(fused[0].id).toBe("b");
    expect(fused[0].matchedChannels).toEqual([
      "lexical",
      "fact_vector",
      "context_vector",
    ]);
  });
});

describe("embedding & rerank providers", () => {
  it("generates normalized deterministic vectors of target dimension", async () => {
    const provider = new MockEmbeddingProvider(128);
    const [v1, v2] = await provider.embedBatch([
      "layered PSD to Live2D automatic rigging",
      "layered PSD to Live2D automatic rigging",
    ]);

    expect(v1).toHaveLength(128);
    expect(v1).toEqual(v2);

    const norm = Math.sqrt(v1.reduce((acc, x) => acc + x * x, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it("builds 3 distinct embedding channels and rerank text across item kinds", async () => {
    const texts = buildEmbeddingTexts({
      kind: "github_repo",
      title: "shitagaki-lab/see-through",
      url: "https://github.com/shitagaki-lab/see-through",
      description: "Single-image Layer Decomposition for Anime Characters",
      summary: "단일 애니 일러스트를 인페인팅된 23개 레이어 PSD로 자동 분해",
      keyFeatures: ["23-layer semantic decomposition", "occlusion inpainting"],
      techStack: ["Python", "PyTorch"],
      contentSnapshot: "SIGGRAPH paper implementation",
      whyInteresting: "psd2live 앞단에 붙여서 Live2D 원스톱 자동화 가능",
      integrationIdeas: "see-through -> psd2live 파이프라인 구성",
      notes: "ComfyUI 래퍼 있음",
      highlights: ["up to 23 semantically distinct layers"],
      tags: ["live2d", "layer-split"],
      inputs: ["single-anime-image"],
      outputs: ["layered-psd"],
    });

    expect(texts.factText).toContain("[github_repo]");
    expect(texts.contextText).toContain("psd2live 앞단");
    expect(texts.contextText).toContain("23 semantically distinct layers");
    expect(texts.ioText).toContain("layered-psd");

    const serialized = serializeForRerank({
      id: "1",
      canonicalKey: "github:shitagaki-lab/see-through",
      kind: "github_repo",
      title: "shitagaki-lab/see-through",
      url: "https://github.com/shitagaki-lab/see-through",
      description: "",
      metadata: { stars: 1000, language: "Python" },
      status: "watching",
      summary: "단일 일러스트를 레이어드 PSD로 분해",
      keyFeatures: [],
      techStack: ["Python"],
      inputs: ["single-anime-image"],
      outputs: ["layered-psd"],
      requirements: {},
      whyInteresting: "psd2live 연동용",
      integrationIdeas: "",
      notes: "",
      tags: ["live2d"],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    expect(serialized).toContain("[single-anime-image] -> [layered-psd]");

    const noop = new NoopRerankerProvider();
    const ranked = await noop.rerank(
      "Live2D",
      [{ id: "1", text: serialized }],
      5,
    );
    expect(ranked).toHaveLength(1);
    expect(ranked[0].id).toBe("1");
  });

  it("masks API keys safely and instantiates Jina / custom providers from runtime settings", () => {
    expect(maskSecret("")).toBe("");
    expect(maskSecret("short")).toBe("••••••••");
    expect(maskSecret("jina_1234567890abcdef")).toBe("jina••••cdef");

    const settings = coreConfigToRuntimeSettings(
      loadCoreConfig({
        EMBEDDING_PROVIDER: "jina",
        JINA_API_KEY: "jina_test_key_1234",
        RERANKER_PROVIDER: "jina",
      }),
    );

    expect(settings.embeddingBaseUrl).toBe("https://api.jina.ai/v1/embeddings");
    expect(settings.rerankerBaseUrl).toBe("https://api.jina.ai/v1/rerank");

    const emb = createEmbeddingProviderFromSettings(settings, { strict: true });
    const rrk = createRerankerProviderFromSettings(settings, { strict: true });
    expect(emb.name).toBe("jina");
    expect(rrk.name).toBe("jina");
  });
});
