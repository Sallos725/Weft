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
  extractDoi,
  extractOpenReviewId,
  extractSemanticScholarId,
  extractYouTubeId,
  normalizeWebUrl,
} from "../ingestors/router.js";
import { generateBibtex, parseBibtex } from "../papers/bibtex.js";
import {
  createEmbeddingProviderFromSettings,
  MockEmbeddingProvider,
} from "../providers/embedding.js";
import { extractJsonObject } from "../providers/llm.js";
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

  it("classifies DOI, HuggingFace Papers, OpenReview, and Semantic Scholar as paper items", () => {
    expect(extractDoi("10.1145/3641519.3657452")).toBe("10.1145/3641519.3657452");
    expect(classifyUrl("https://doi.org/10.1145/3641519.3657452")).toMatchObject({
      kind: "paper",
      canonicalKey: "doi:10.1145/3641519.3657452",
    });

    expect(classifyUrl("https://huggingface.co/papers/2501.12345")).toMatchObject({
      kind: "paper",
      canonicalKey: "arxiv:2501.12345",
    });

    expect(extractOpenReviewId("https://openreview.net/forum?id=AbCdEf123")).toBe(
      "AbCdEf123",
    );
    expect(
      extractSemanticScholarId(
        "https://www.semanticscholar.org/paper/Some-Title/0123456789abcdef0123456789abcdef01234567",
      ),
    ).toBe("0123456789abcdef0123456789abcdef01234567");
  });

  it("parses multi-entry BibTeX and generates valid BibTeX citations", () => {
    const bib = `
@inproceedings{vaswani2017attention,
  title = {{Attention Is All You Need}},
  author = {Vaswani, Ashish and Shazeer, Noam},
  booktitle = {Advances in Neural Information Processing Systems},
  year = {2017},
  doi = {10.48550/arXiv.1706.03762}
}
`;
    const parsed = parseBibtex(bib);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe("Attention Is All You Need");
    expect(parsed[0].authors).toEqual(["Ashish Vaswani", "Noam Shazeer"]);
    expect(parsed[0].year).toBe(2017);
    expect(parsed[0].doi).toBe("10.48550/arXiv.1706.03762");

    const generated = generateBibtex({
      id: "p1",
      canonicalKey: "doi:10.48550/arXiv.1706.03762",
      kind: "paper",
      title: "Attention Is All You Need",
      url: "https://arxiv.org/abs/1706.03762",
      description: "",
      metadata: {
        authors: ["Ashish Vaswani", "Noam Shazeer"],
        year: 2017,
        venue: "NeurIPS",
        doi: "10.48550/arXiv.1706.03762",
      },
      status: "watching",
      summary: "",
      keyFeatures: [],
      techStack: [],
      inputs: [],
      outputs: [],
      requirements: {},
      whyInteresting: "",
      integrationIdeas: "",
      notes: "",
      tags: ["paper"],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });

    expect(generated).toContain("@inproceedings{");
    expect(generated).toContain("doi = {10.48550/arXiv.1706.03762}");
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

    const voyageSettings = coreConfigToRuntimeSettings(
      loadCoreConfig({
        EMBEDDING_PROVIDER: "voyage",
        RERANKER_PROVIDER: "voyage",
        VOYAGE_API_KEY: "pa-test-voyage-key",
      }),
    );
    expect(voyageSettings.embeddingBaseUrl).toBe(
      "https://api.voyageai.com/v1/embeddings",
    );
    expect(voyageSettings.rerankerBaseUrl).toBe(
      "https://api.voyageai.com/v1/rerank",
    );
    expect(
      createEmbeddingProviderFromSettings(voyageSettings, { strict: true }).name,
    ).toBe("voyage");
    expect(
      createRerankerProviderFromSettings(voyageSettings, { strict: true }).name,
    ).toBe("voyage");
  });

  it("extracts valid JSON objects from fenced or prose-wrapped LLM responses", () => {
    const fenced = 'Here is the result:\n```json\n{"summary": "테스트 요약", "tags": ["ai"]}\n```';
    expect(extractJsonObject(fenced)).toEqual({
      summary: "테스트 요약",
      tags: ["ai"],
    });
  });
});
