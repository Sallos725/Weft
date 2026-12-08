import {
  Activity,
  BookmarkPlus,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, getSavedToken, setSavedToken } from "../api";
import type {
  EmbeddingProviderType,
  LlmProviderType,
  MaskedRuntimeSettings,
  ProviderTestResult,
  ReindexResult,
  RerankerProviderType,
  RuntimeSettingsPatch,
} from "../types";

interface ProviderOption<T extends string> {
  id: T;
  name: string;
  badge: string;
  desc: string;
  defaultUrl: string;
  defaultModel: string;
  models: string[];
  needsKey: boolean;
}

const EMBEDDING_OPTIONS: ProviderOption<EmbeddingProviderType>[] = [
  {
    id: "jina",
    name: "Jina Embeddings",
    badge: "다국어 추천",
    desc: "jina-embeddings-v3 · query/passage 태스크 분리 + Matryoshka 차원 지원",
    defaultUrl: "https://api.jina.ai/v1/embeddings",
    defaultModel: "jina-embeddings-v3",
    models: ["jina-embeddings-v3", "jina-clip-v2"],
    needsKey: true,
  },
  {
    id: "voyage",
    name: "Voyage AI (MongoDB)",
    badge: "고정밀 추천",
    desc: "voyage-3.5 / voyage-4-large · input_type & output_dimension 네이티브 지원",
    defaultUrl: "https://api.voyageai.com/v1/embeddings",
    defaultModel: "voyage-3.5",
    models: [
      "voyage-4-large",
      "voyage-3.5",
      "voyage-3.5-lite",
      "voyage-code-3",
      "voyage-multilingual-2",
    ],
    needsKey: true,
  },
  {
    id: "gemini",
    name: "Google Gemini",
    badge: "무료 티어",
    desc: "gemini-embedding-001 · 한/영 크로스링구얼 성능 우수",
    defaultUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-embedding-001",
    models: ["gemini-embedding-001", "text-embedding-004"],
    needsKey: true,
  },
  {
    id: "openai",
    name: "OpenAI",
    badge: "표준 API",
    desc: "text-embedding-3-small / large · 안정적인 상용 임베딩",
    defaultUrl: "https://api.openai.com/v1/embeddings",
    defaultModel: "text-embedding-3-small",
    models: ["text-embedding-3-small", "text-embedding-3-large"],
    needsKey: true,
  },
  {
    id: "ollama",
    name: "Ollama (Local)",
    badge: "무료 / 로컬",
    desc: "호스트/컨테이너 Ollama에서 bge-m3 등 로컬 실행",
    defaultUrl: "http://host.docker.internal:11434",
    defaultModel: "bge-m3",
    models: ["bge-m3", "nomic-embed-text", "mxbai-embed-large"],
    needsKey: false,
  },
  {
    id: "custom",
    name: "Custom OpenAI-Compatible",
    badge: "커스텀 URL",
    desc: "LiteLLM, vLLM, SiliconFlow, 자체 임베딩 프록시 연결",
    defaultUrl: "https://api.openai.com/v1/embeddings",
    defaultModel: "text-embedding-3-small",
    models: [],
    needsKey: false,
  },
  {
    id: "mock",
    name: "Mock (Offline)",
    badge: "개발/테스트",
    desc: "외부 호출 없이 해시 벡터로 동작 (시맨틱 품질 낮음)",
    defaultUrl: "",
    defaultModel: "deterministic-hash",
    models: [],
    needsKey: false,
  },
];

const RERANKER_OPTIONS: ProviderOption<RerankerProviderType>[] = [
  {
    id: "jina",
    name: "Jina Reranker",
    badge: "한/영 최강",
    desc: "jina-reranker-v2-base-multilingual · 100+ 언어 정밀 재정렬",
    defaultUrl: "https://api.jina.ai/v1/rerank",
    defaultModel: "jina-reranker-v2-base-multilingual",
    models: [
      "jina-reranker-v2-base-multilingual",
      "jina-reranker-v3",
      "jina-colbert-v2",
    ],
    needsKey: true,
  },
  {
    id: "voyage",
    name: "Voyage Rerank",
    badge: "고정밀 API",
    desc: "rerank-2.5 / rerank-3 · Voyage AI 네이티브 리랭크 (top_k / data 응답)",
    defaultUrl: "https://api.voyageai.com/v1/rerank",
    defaultModel: "rerank-2.5",
    models: ["rerank-2.5", "rerank-2.5-lite", "rerank-3", "rerank-3-lite"],
    needsKey: true,
  },
  {
    id: "cohere",
    name: "Cohere Rerank",
    badge: "고정밀 API",
    desc: "rerank-v3.5 · 다국어 및 구조화 JSON/문서 랭킹 강점",
    defaultUrl: "https://api.cohere.com/v2/rerank",
    defaultModel: "rerank-v3.5",
    models: ["rerank-v3.5", "rerank-multilingual-v3.0"],
    needsKey: true,
  },
  {
    id: "tei",
    name: "HuggingFace TEI (Local)",
    badge: "무료 / 로컬",
    desc: "로컬 컨테이너에서 BAAI/bge-reranker-v2-m3 직접 구동",
    defaultUrl: "http://host.docker.internal:8081/rerank",
    defaultModel: "BAAI/bge-reranker-v2-m3",
    models: ["BAAI/bge-reranker-v2-m3"],
    needsKey: false,
  },
  {
    id: "custom",
    name: "Custom Rerank Endpoint",
    badge: "커스텀 URL",
    desc: "Jina/Cohere 호환 /rerank 프로토콜 서버 (vLLM, Infinity 등)",
    defaultUrl: "https://api.jina.ai/v1/rerank",
    defaultModel: "jina-reranker-v2-base-multilingual",
    models: [],
    needsKey: false,
  },
  {
    id: "none",
    name: "Disabled (RRF Only)",
    badge: "리랭크 끔",
    desc: "1차 하이브리드 RRF 점수만으로 정렬",
    defaultUrl: "",
    defaultModel: "",
    models: [],
    needsKey: false,
  },
];

const LLM_OPTIONS: ProviderOption<LlmProviderType>[] = [
  {
    id: "none",
    name: "Disabled (MCP 위임만)",
    badge: "기본 · 비용 0원",
    desc: "서버 LLM 미사용 · AI 채팅(MCP)으로만 정리",
    defaultUrl: "",
    defaultModel: "",
    models: [],
    needsKey: false,
  },
  {
    id: "gemini",
    name: "Google Gemini",
    badge: "빠르고 저렴",
    desc: "gemini-2.5-flash · 한국어 요약·I/O 추출 품질 최상",
    defaultUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"],
    needsKey: true,
  },
  {
    id: "ollama",
    name: "Ollama (Local)",
    badge: "무료 / 로컬",
    desc: "호스트 Ollama로 완전 무료 백그라운드 자동 정리",
    defaultUrl: "http://host.docker.internal:11434",
    defaultModel: "qwen3:8b",
    models: ["qwen3:8b", "gemma3:12b", "llama3.1:8b"],
    needsKey: false,
  },
  {
    id: "openai",
    name: "OpenAI",
    badge: "표준 API",
    desc: "gpt-4.1-mini / gpt-4o-mini · 안정적인 JSON 구조화",
    defaultUrl: "https://api.openai.com/v1/chat/completions",
    defaultModel: "gpt-4.1-mini",
    models: ["gpt-4.1-mini", "gpt-4.1-nano", "gpt-4o-mini"],
    needsKey: true,
  },
  {
    id: "custom",
    name: "Custom OpenAI-Compatible",
    badge: "OpenRouter / LiteLLM",
    desc: "OpenRouter, LiteLLM, vLLM, 사설 호환 Chat Completions 엔드포인트",
    defaultUrl: "https://openrouter.ai/api/v1/chat/completions",
    defaultModel: "google/gemini-2.5-flash",
    models: [
      "google/gemini-2.5-flash",
      "anthropic/claude-3.5-haiku",
      "openai/gpt-4.1-mini",
    ],
    needsKey: false,
  },
];

interface SettingsViewProps {
  onSettingsUpdated: () => void;
  onNotify: (
    tone: "success" | "error" | "info",
    title: string,
    description?: string,
  ) => void;
}

export function SettingsView({
  onSettingsUpdated,
  onNotify,
}: SettingsViewProps) {
  const [loaded, setLoaded] = useState<MaskedRuntimeSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Embedding form state
  const [embProvider, setEmbProvider] = useState<EmbeddingProviderType>("jina");
  const [embBaseUrl, setEmbBaseUrl] = useState("");
  const [embModel, setEmbModel] = useState("");
  const [embApiKey, setEmbApiKey] = useState("");
  const [clearEmbKey, setClearEmbKey] = useState(false);
  const [showEmbKey, setShowEmbKey] = useState(false);

  // Reranker form state
  const [rrkProvider, setRrkProvider] = useState<RerankerProviderType>("jina");
  const [rrkBaseUrl, setRrkBaseUrl] = useState("");
  const [rrkModel, setRrkModel] = useState("");
  const [rrkApiKey, setRrkApiKey] = useState("");
  const [clearRrkKey, setClearRrkKey] = useState(false);
  const [showRrkKey, setShowRrkKey] = useState(false);

  // Sources & Reader form state
  const [githubToken, setGithubToken] = useState("");
  const [clearGithubToken, setClearGithubToken] = useState(false);
  const [showGithubToken, setShowGithubToken] = useState(false);
  const [readerUrl, setReaderUrl] = useState("");
  const [readerApiKey, setReaderApiKey] = useState("");
  const [clearReaderKey, setClearReaderKey] = useState(false);
  const [showReaderKey, setShowReaderKey] = useState(false);

  // LLM Auto-Enrichment form state
  const [llmProvider, setLlmProvider] = useState<LlmProviderType>("none");
  const [llmBaseUrl, setLlmBaseUrl] = useState("");
  const [llmModel, setLlmModel] = useState("");
  const [llmApiKey, setLlmApiKey] = useState("");
  const [clearLlmKey, setClearLlmKey] = useState(false);
  const [showLlmKey, setShowLlmKey] = useState(false);
  const [autoEnrich, setAutoEnrich] = useState(true);

  // Browser Bearer token & origin for MCP / Bookmarklet
  const [clientToken, setClientToken] = useState(() => getSavedToken());
  const [showClientToken, setShowClientToken] = useState(false);
  const [serverOrigin, setServerOrigin] = useState(
    () => window.location.origin,
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Tests & Reindex
  const [testingEmb, setTestingEmb] = useState(false);
  const [embTestResult, setEmbTestResult] = useState<ProviderTestResult | null>(
    null,
  );
  const [testingRrk, setTestingRrk] = useState(false);
  const [rrkTestResult, setRrkTestResult] = useState<ProviderTestResult | null>(
    null,
  );
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<ProviderTestResult | null>(
    null,
  );
  const [reindexing, setReindexing] = useState(false);
  const [reindexResult, setReindexResult] = useState<ReindexResult | null>(null);

  const hydrate = (s: MaskedRuntimeSettings) => {
    setLoaded(s);
    setEmbProvider(s.embeddingProvider);
    setEmbBaseUrl(s.embeddingBaseUrl);
    setEmbModel(s.embeddingModel);
    setEmbApiKey("");
    setClearEmbKey(false);

    setRrkProvider(s.rerankerProvider);
    setRrkBaseUrl(s.rerankerBaseUrl);
    setRrkModel(s.rerankerModel);
    setRrkApiKey("");
    setClearRrkKey(false);

    setGithubToken("");
    setClearGithubToken(false);
    setReaderUrl(s.webReaderFallbackUrl);
    setReaderApiKey("");
    setClearReaderKey(false);

    setLlmProvider(s.llmProvider);
    setLlmBaseUrl(s.llmBaseUrl);
    setLlmModel(s.llmModel);
    setLlmApiKey("");
    setClearLlmKey(false);
    setAutoEnrich(s.autoEnrichOnInbox);
  };

  useEffect(() => {
    setLoading(true);
    api
      .getSettings()
      .then(({ settings }) => hydrate(settings))
      .catch((err) => {
        onNotify(
          "error",
          "설정을 불러오지 못했습니다",
          err instanceof Error ? err.message : undefined,
        );
      })
      .finally(() => setLoading(false));
  }, [onNotify]);

  const currentEmbMeta =
    EMBEDDING_OPTIONS.find((o) => o.id === embProvider) ?? EMBEDDING_OPTIONS[0];
  const currentRrkMeta =
    RERANKER_OPTIONS.find((o) => o.id === rrkProvider) ?? RERANKER_OPTIONS[0];
  const currentLlmMeta =
    LLM_OPTIONS.find((o) => o.id === llmProvider) ?? LLM_OPTIONS[0];

  const handleSelectEmbProvider = (next: EmbeddingProviderType) => {
    setEmbProvider(next);
    const meta = EMBEDDING_OPTIONS.find((o) => o.id === next);
    if (meta) {
      setEmbBaseUrl(meta.defaultUrl);
      setEmbModel(meta.defaultModel);
    }
    setEmbTestResult(null);
  };

  const handleSelectRrkProvider = (next: RerankerProviderType) => {
    setRrkProvider(next);
    const meta = RERANKER_OPTIONS.find((o) => o.id === next);
    if (meta) {
      setRrkBaseUrl(meta.defaultUrl);
      setRrkModel(meta.defaultModel);
    }
    setRrkTestResult(null);
  };

  const handleSelectLlmProvider = (next: LlmProviderType) => {
    setLlmProvider(next);
    const meta = LLM_OPTIONS.find((o) => o.id === next);
    if (meta) {
      setLlmBaseUrl(meta.defaultUrl);
      setLlmModel(meta.defaultModel);
    }
    setLlmTestResult(null);
  };

  const buildPatch = (): RuntimeSettingsPatch => {
    const patch: RuntimeSettingsPatch = {
      embeddingProvider: embProvider,
      embeddingBaseUrl: embBaseUrl.trim(),
      embeddingModel: embModel.trim(),
      rerankerProvider: rrkProvider,
      rerankerBaseUrl: rrkBaseUrl.trim(),
      rerankerModel: rrkModel.trim(),
      webReaderFallbackUrl: readerUrl.trim(),
      llmProvider,
      llmBaseUrl: llmBaseUrl.trim(),
      llmModel: llmModel.trim(),
      autoEnrichOnInbox: autoEnrich,
    };

    if (clearEmbKey) patch.embeddingApiKey = "";
    else if (embApiKey.trim()) patch.embeddingApiKey = embApiKey.trim();

    if (clearRrkKey) patch.rerankerApiKey = "";
    else if (rrkApiKey.trim()) patch.rerankerApiKey = rrkApiKey.trim();

    if (clearGithubToken) patch.githubToken = "";
    else if (githubToken.trim()) patch.githubToken = githubToken.trim();

    if (clearReaderKey) patch.webReaderApiKey = "";
    else if (readerApiKey.trim()) patch.webReaderApiKey = readerApiKey.trim();

    if (clearLlmKey) patch.llmApiKey = "";
    else if (llmApiKey.trim()) patch.llmApiKey = llmApiKey.trim();

    return patch;
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const { settings } = await api.updateSettings(buildPatch());
      hydrate(settings);
      onSettingsUpdated();
      onNotify(
        "success",
        "설정이 즉시 반영되었습니다",
        `Embedding: ${settings.activeEmbeddingProvider} · Reranker: ${settings.activeRerankerProvider}`,
      );
    } catch (err) {
      onNotify(
        "error",
        "설정 저장 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmbedding = async () => {
    setTestingEmb(true);
    setEmbTestResult(null);
    try {
      const patch = buildPatch();
      const res = await api.testEmbedding({
        embeddingProvider: patch.embeddingProvider,
        embeddingBaseUrl: patch.embeddingBaseUrl,
        embeddingModel: patch.embeddingModel,
        embeddingApiKey: patch.embeddingApiKey,
      });
      setEmbTestResult(res);
    } catch (err) {
      setEmbTestResult({
        ok: false,
        provider: embProvider,
        latencyMs: 0,
        detail: "테스트 요청 오류",
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingEmb(false);
    }
  };

  const handleTestRerank = async () => {
    setTestingRrk(true);
    setRrkTestResult(null);
    try {
      const patch = buildPatch();
      const res = await api.testRerank({
        rerankerProvider: patch.rerankerProvider,
        rerankerBaseUrl: patch.rerankerBaseUrl,
        rerankerModel: patch.rerankerModel,
        rerankerApiKey: patch.rerankerApiKey,
      });
      setRrkTestResult(res);
    } catch (err) {
      setRrkTestResult({
        ok: false,
        provider: rrkProvider,
        latencyMs: 0,
        detail: "테스트 요청 오류",
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingRrk(false);
    }
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    setLlmTestResult(null);
    try {
      const patch = buildPatch();
      const res = await api.testLlm({
        llmProvider: patch.llmProvider,
        llmBaseUrl: patch.llmBaseUrl,
        llmModel: patch.llmModel,
        llmApiKey: patch.llmApiKey,
      });
      setLlmTestResult(res);
    } catch (err) {
      setLlmTestResult({
        ok: false,
        provider: llmProvider,
        latencyMs: 0,
        detail: "테스트 요청 오류",
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingLlm(false);
    }
  };

  const handleReindex = async () => {
    setReindexing(true);
    setReindexResult(null);
    try {
      const res = await api.reindexAll();
      setReindexResult(res);
      onNotify(
        "success",
        `재인덱싱 완료 (${res.reindexed}/${res.total}건)`,
        `프로바이더: ${res.provider} · ${res.durationMs}ms`,
      );
    } catch (err) {
      onNotify(
        "error",
        "재인덱싱 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setReindexing(false);
    }
  };

  const handleSyncJinaKey = () => {
    const key = embApiKey.trim() || rrkApiKey.trim() || readerApiKey.trim();
    if (!key) {
      onNotify(
        "info",
        "복사할 새 Jina API 키가 입력란에 없습니다",
        "먼저 Jina API 키를 한 곳에 입력한 뒤 눌러주세요.",
      );
      return;
    }
    if (embProvider === "jina") {
      setEmbApiKey(key);
      setClearEmbKey(false);
    }
    if (rrkProvider === "jina") {
      setRrkApiKey(key);
      setClearRrkKey(false);
    }
    setReaderApiKey(key);
    setClearReaderKey(false);
    onNotify("success", "입력한 Jina API 키를 Jina 항목들에 일괄 채웠습니다");
  };

  const cleanOrigin = serverOrigin.replace(/\/+$/, "");

  const mcpConfigJson = useMemo(() => {
    const cfg: Record<string, unknown> = {
      mcpServers: {
        weft: {
          url: `${cleanOrigin}/mcp`,
          ...(clientToken.trim()
            ? { headers: { Authorization: `Bearer ${clientToken.trim()}` } }
            : {}),
        },
      },
    };
    return JSON.stringify(cfg, null, 2);
  }, [cleanOrigin, clientToken]);

  const bookmarkletCode = useMemo(() => {
    const headersJson = clientToken.trim()
      ? `{"Content-Type":"application/json","Authorization":"Bearer ${clientToken.trim()}"}`
      : `{"Content-Type":"application/json"}`;

    return `javascript:(()=>{const sel=window.getSelection?String(window.getSelection()).trim():"";const why=prompt("왜 재밌었나요? (한 줄 메모)",sel.slice(0,120));if(why===null)return;fetch("${cleanOrigin}/api/items/inbox",{method:"POST",headers:${headersJson},body:JSON.stringify({url:location.href,title:document.title,whyInteresting:why,highlight:sel||undefined})}).then(r=>r.ok?alert("Weft Inbox에 저장 완료!"):r.text().then(t=>alert("저장 실패: "+t))).catch(e=>alert("요청 실패: "+e));})();`;
  }, [cleanOrigin, clientToken]);

  const copyText = async (id: string, text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    onNotify("success", `${label} 복사 완료`);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  if (loading) {
    return (
      <div className="settings-loading">
        <Loader2 size={20} className="spin" /> 설정을 불러오는 중...
      </div>
    );
  }

  return (
    <div className="settings-page">
      <div className="settings-header">
        <div>
          <h1>엔진 & 연결 설정</h1>
          <p className="muted">
            임베딩·리랭커·Jina Reader 엔드포인트와 API 키를 저장하면 컨테이너
            재시작 없이 즉시 반영됩니다.
          </p>
        </div>
        <div className="btn-group">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleSyncJinaKey}
            title="입력된 Jina API 키를 Jina 임베딩/리랭커/Reader에 한 번에 적용"
          >
            <Sparkles size={14} /> Jina 키 일괄 채우기
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void handleSaveAll()}
          >
            {saving ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Save size={14} />
            )}
            {saving ? "저장 중..." : "모든 설정 저장"}
          </button>
        </div>
      </div>

      <div className="settings-layout">
        <aside className="settings-toc">
          <a href="#sec-embedding" className="toc-link">
            <Cpu size={14} /> 임베딩 엔진
          </a>
          <a href="#sec-rerank" className="toc-link">
            <Activity size={14} /> 리랭커 엔진
          </a>
          <a href="#sec-llm" className="toc-link">
            <Bot size={14} /> 자동 정리 LLM
          </a>
          <a href="#sec-sources" className="toc-link">
            <Globe size={14} /> Jina Reader & GitHub
          </a>
          <a href="#sec-clients" className="toc-link">
            <Terminal size={14} /> MCP & Bookmarklet
          </a>

          {loaded && (
            <div className="status-summary-card">
              <div className="summary-label">현재 활성 상태</div>
              <div className="summary-row">
                <span>Embedding</span>
                <span
                  className={`status-dot-label ${loaded.activeEmbeddingProvider === "mock" ? "warn" : "ok"}`}
                >
                  {loaded.activeEmbeddingProvider}
                </span>
              </div>
              <div className="summary-row">
                <span>Reranker</span>
                <span
                  className={`status-dot-label ${loaded.activeRerankerProvider === "none" ? "idle" : "ok"}`}
                >
                  {loaded.activeRerankerProvider}
                </span>
              </div>
              <div className="summary-row">
                <span>Auto LLM</span>
                <span
                  className={`status-dot-label ${loaded.activeLlmProvider === "none" ? "idle" : "ok"}`}
                >
                  {loaded.activeLlmProvider}
                </span>
              </div>
              <div className="summary-row">
                <span>Reader Fallback</span>
                <span
                  className={`status-dot-label ${loaded.webReaderFallbackUrl ? "ok" : "idle"}`}
                >
                  {loaded.webReaderFallbackUrl ? "ON" : "OFF"}
                </span>
              </div>
            </div>
          )}
        </aside>

        <div className="settings-sections">
          {/* 1. EMBEDDING */}
          <section id="sec-embedding" className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>
                  <Cpu size={17} /> 1. 임베딩 엔진 (3-Channel Vector Search)
                </h2>
                <p className="muted-sm">
                  Facts · My Context · I/O 3개 채널을 {loaded?.embeddingDimensions ?? 1024}차원 벡터로 인덱싱합니다.
                </p>
              </div>
              <span
                className={`pill-badge ${loaded?.activeEmbeddingProvider === "mock" ? "badge-warn" : "badge-ok"}`}
              >
                활성: {loaded?.activeEmbeddingProvider ?? "mock"}
              </span>
            </div>

            <div className="provider-grid">
              {EMBEDDING_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`provider-card ${embProvider === opt.id ? "selected" : ""}`}
                  onClick={() => handleSelectEmbProvider(opt.id)}
                >
                  <div className="provider-card-top">
                    <span className="provider-name">{opt.name}</span>
                    <span className="provider-tag">{opt.badge}</span>
                  </div>
                  <p className="provider-desc">{opt.desc}</p>
                </button>
              ))}
            </div>

            {embProvider !== "mock" && (
              <div className="settings-fields">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="emb-url">Endpoint URL</label>
                    {embProvider === "ollama" && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setEmbBaseUrl("http://host.docker.internal:11434")
                        }
                      >
                        호스트 Ollama 프리셋
                      </button>
                    )}
                    {embProvider === "jina" && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setEmbBaseUrl("https://api.jina.ai/v1/embeddings")
                        }
                      >
                        Jina 공식 URL
                      </button>
                    )}
                    {embProvider === "voyage" && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setEmbBaseUrl("https://api.voyageai.com/v1/embeddings")
                        }
                      >
                        Voyage 공식 URL
                      </button>
                    )}
                  </div>
                  <input
                    id="emb-url"
                    className="mono-input"
                    value={embBaseUrl}
                    onChange={(e) => setEmbBaseUrl(e.target.value)}
                    placeholder={currentEmbMeta.defaultUrl}
                  />
                </div>

                <div className="field">
                  <label htmlFor="emb-model">Model Name</label>
                  <input
                    id="emb-model"
                    className="mono-input"
                    value={embModel}
                    onChange={(e) => setEmbModel(e.target.value)}
                    placeholder={currentEmbMeta.defaultModel}
                  />
                  {currentEmbMeta.models.length > 0 && (
                    <div className="preset-chips">
                      {currentEmbMeta.models.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`preset-chip ${embModel === m ? "active" : ""}`}
                          onClick={() => setEmbModel(m)}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="emb-key">
                      API Key{" "}
                      {!currentEmbMeta.needsKey && (
                        <span className="muted-xs">(선택)</span>
                      )}
                    </label>
                    {loaded?.hasEmbeddingApiKey && !clearEmbKey && (
                      <span className="saved-key-badge">
                        저장됨: {loaded.embeddingApiKeyPreview}
                      </span>
                    )}
                    {clearEmbKey && (
                      <span className="saved-key-badge cleared">
                        저장 시 키 삭제 예정
                      </span>
                    )}
                  </div>
                  <div className="secret-input-row">
                    <input
                      id="emb-key"
                      type={showEmbKey ? "text" : "password"}
                      className="mono-input"
                      value={embApiKey}
                      onChange={(e) => {
                        setEmbApiKey(e.target.value);
                        setClearEmbKey(false);
                      }}
                      placeholder={
                        loaded?.hasEmbeddingApiKey
                          ? "비워두면 기존 저장된 키 유지 · 변경 시 새 키 입력"
                          : "API 키 입력 (예: jina_..., AIza..., sk-...)"
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setShowEmbKey((v) => !v)}
                      aria-label="Toggle API key visibility"
                    >
                      {showEmbKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    {loaded?.hasEmbeddingApiKey && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => {
                          setEmbApiKey("");
                          setClearEmbKey(true);
                        }}
                        title="저장된 키 지우기"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="settings-card-footer">
              <div className="btn-group">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={testingEmb}
                  onClick={() => void handleTestEmbedding()}
                >
                  {testingEmb ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Activity size={14} />
                  )}
                  임베딩 연결 테스트
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={reindexing}
                  onClick={() => void handleReindex()}
                >
                  {reindexing ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Database size={14} />
                  )}
                  전체 아카이브 재인덱싱
                </button>
              </div>
              <span className="muted-xs">
                프로바이더 변경 후 재인덱싱하면 기존 아이템도 새 벡터로
                갱신됩니다.
              </span>
            </div>

            {embTestResult && (
              <div
                className={`test-banner ${embTestResult.ok ? "ok" : "error"}`}
              >
                {embTestResult.ok ? (
                  <CheckCircle2 size={16} />
                ) : (
                  <XCircle size={16} />
                )}
                <div>
                  <strong>
                    {embTestResult.detail} ({embTestResult.latencyMs}ms)
                  </strong>
                  {embTestResult.error && (
                    <div className="test-error-msg">{embTestResult.error}</div>
                  )}
                </div>
              </div>
            )}

            {reindexResult && (
              <div className="test-banner ok">
                <CheckCircle2 size={16} />
                <div>
                  <strong>
                    재인덱싱 완료: {reindexResult.reindexed}/{reindexResult.total}
                    건 성공
                    {reindexResult.failed > 0
                      ? `, ${reindexResult.failed}건 실패`
                      : ""}
                  </strong>
                  <div className="muted-xs">
                    엔진: {reindexResult.provider} · {reindexResult.durationMs}ms
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 2. RERANKER */}
          <section id="sec-rerank" className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>
                  <Activity size={17} /> 2. 리랭커 엔진 (Cross-Encoder Rerank)
                </h2>
                <p className="muted-sm">
                  1차 하이브리드 검색 후보(Top 25)를 한국어 의도 · I/O 적합성
                  기준으로 정밀 재정렬합니다.
                </p>
              </div>
              <span
                className={`pill-badge ${loaded?.activeRerankerProvider === "none" ? "badge-idle" : "badge-ok"}`}
              >
                활성: {loaded?.activeRerankerProvider ?? "none"}
              </span>
            </div>

            <div className="provider-grid">
              {RERANKER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`provider-card ${rrkProvider === opt.id ? "selected" : ""}`}
                  onClick={() => handleSelectRrkProvider(opt.id)}
                >
                  <div className="provider-card-top">
                    <span className="provider-name">{opt.name}</span>
                    <span className="provider-tag">{opt.badge}</span>
                  </div>
                  <p className="provider-desc">{opt.desc}</p>
                </button>
              ))}
            </div>

            {rrkProvider !== "none" && (
              <div className="settings-fields">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="rrk-url">Endpoint URL</label>
                    {rrkProvider === "jina" && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setRrkBaseUrl("https://api.jina.ai/v1/rerank")
                        }
                      >
                        Jina 공식 URL
                      </button>
                    )}
                    {rrkProvider === "voyage" && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setRrkBaseUrl("https://api.voyageai.com/v1/rerank")
                        }
                      >
                        Voyage 공식 URL
                      </button>
                    )}
                    {rrkProvider === "cohere" && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setRrkBaseUrl("https://api.cohere.com/v2/rerank")
                        }
                      >
                        Cohere v2 URL
                      </button>
                    )}
                  </div>
                  <input
                    id="rrk-url"
                    className="mono-input"
                    value={rrkBaseUrl}
                    onChange={(e) => setRrkBaseUrl(e.target.value)}
                    placeholder={currentRrkMeta.defaultUrl}
                  />
                </div>

                {rrkProvider !== "tei" && (
                  <div className="field">
                    <label htmlFor="rrk-model">Model Name</label>
                    <input
                      id="rrk-model"
                      className="mono-input"
                      value={rrkModel}
                      onChange={(e) => setRrkModel(e.target.value)}
                      placeholder={currentRrkMeta.defaultModel}
                    />
                    {currentRrkMeta.models.length > 0 && (
                      <div className="preset-chips">
                        {currentRrkMeta.models.map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={`preset-chip ${rrkModel === m ? "active" : ""}`}
                            onClick={() => setRrkModel(m)}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="rrk-key">
                      API Key{" "}
                      {!currentRrkMeta.needsKey && (
                        <span className="muted-xs">(선택)</span>
                      )}
                    </label>
                    {loaded?.hasRerankerApiKey && !clearRrkKey && (
                      <span className="saved-key-badge">
                        저장됨: {loaded.rerankerApiKeyPreview}
                      </span>
                    )}
                    {clearRrkKey && (
                      <span className="saved-key-badge cleared">
                        저장 시 키 삭제 예정
                      </span>
                    )}
                  </div>
                  <div className="secret-input-row">
                    <input
                      id="rrk-key"
                      type={showRrkKey ? "text" : "password"}
                      className="mono-input"
                      value={rrkApiKey}
                      onChange={(e) => {
                        setRrkApiKey(e.target.value);
                        setClearRrkKey(false);
                      }}
                      placeholder={
                        loaded?.hasRerankerApiKey
                          ? "비워두면 기존 키 유지 · 변경 시 새 키 입력"
                          : "Jina / Cohere / Custom Bearer 키 입력"
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setShowRrkKey((v) => !v)}
                      aria-label="Toggle reranker API key visibility"
                    >
                      {showRrkKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    {loaded?.hasRerankerApiKey && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => {
                          setRrkApiKey("");
                          setClearRrkKey(true);
                        }}
                        title="저장된 키 지우기"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="settings-card-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={testingRrk || rrkProvider === "none"}
                onClick={() => void handleTestRerank()}
              >
                {testingRrk ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Activity size={14} />
                )}
                리랭크 연결 테스트
              </button>
              <span className="muted-xs">
                한/영 테스트 질의로 실제 Cross-Encoder 점수를 확인합니다.
              </span>
            </div>

            {rrkTestResult && (
              <div
                className={`test-banner ${rrkTestResult.ok ? "ok" : "error"}`}
              >
                {rrkTestResult.ok ? (
                  <CheckCircle2 size={16} />
                ) : (
                  <XCircle size={16} />
                )}
                <div>
                  <strong>
                    {rrkTestResult.detail} ({rrkTestResult.latencyMs}ms)
                  </strong>
                  {rrkTestResult.error && (
                    <div className="test-error-msg">{rrkTestResult.error}</div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 3. OPTIONAL BACKGROUND LLM */}
          <section id="sec-llm" className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>
                  <Bot size={17} /> 3. 자동 정리 LLM (Optional Background
                  Enrichment)
                </h2>
                <p className="muted-sm">
                  링크·PDF만 빠르게 던져둬도 백그라운드에서 한국어 요약 · 핵심
                  기능 · I/O · 태그 · 기존 아카이브와의 관계를 자동 정리합니다.
                </p>
              </div>
              <span
                className={`pill-badge ${loaded?.activeLlmProvider === "none" ? "badge-idle" : "badge-ok"}`}
              >
                활성: {loaded?.activeLlmProvider ?? "none"}
              </span>
            </div>

            <div className="provider-grid">
              {LLM_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`provider-card ${llmProvider === opt.id ? "selected" : ""}`}
                  onClick={() => handleSelectLlmProvider(opt.id)}
                >
                  <div className="provider-card-top">
                    <span className="provider-name">{opt.name}</span>
                    <span className="provider-tag">{opt.badge}</span>
                  </div>
                  <p className="provider-desc">{opt.desc}</p>
                </button>
              ))}
            </div>

            {llmProvider !== "none" && (
              <div className="settings-fields">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="llm-url">Endpoint URL</label>
                    {llmProvider === "ollama" && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setLlmBaseUrl("http://host.docker.internal:11434")
                        }
                      >
                        호스트 Ollama 프리셋
                      </button>
                    )}
                    {llmProvider === "custom" && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setLlmBaseUrl(
                            "https://openrouter.ai/api/v1/chat/completions",
                          )
                        }
                      >
                        OpenRouter 프리셋
                      </button>
                    )}
                  </div>
                  <input
                    id="llm-url"
                    className="mono-input"
                    value={llmBaseUrl}
                    onChange={(e) => setLlmBaseUrl(e.target.value)}
                    placeholder={currentLlmMeta.defaultUrl}
                  />
                </div>

                <div className="field">
                  <label htmlFor="llm-model">Model Name</label>
                  <input
                    id="llm-model"
                    className="mono-input"
                    value={llmModel}
                    onChange={(e) => setLlmModel(e.target.value)}
                    placeholder={currentLlmMeta.defaultModel}
                  />
                  {currentLlmMeta.models.length > 0 && (
                    <div className="preset-chips">
                      {currentLlmMeta.models.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`preset-chip ${llmModel === m ? "active" : ""}`}
                          onClick={() => setLlmModel(m)}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="llm-key">
                      API Key{" "}
                      {!currentLlmMeta.needsKey && (
                        <span className="muted-xs">(선택)</span>
                      )}
                    </label>
                    {loaded?.hasLlmApiKey && !clearLlmKey && (
                      <span className="saved-key-badge">
                        저장됨: {loaded.llmApiKeyPreview}
                      </span>
                    )}
                    {clearLlmKey && (
                      <span className="saved-key-badge cleared">
                        저장 시 키 삭제 예정
                      </span>
                    )}
                  </div>
                  <div className="secret-input-row">
                    <input
                      id="llm-key"
                      type={showLlmKey ? "text" : "password"}
                      className="mono-input"
                      value={llmApiKey}
                      onChange={(e) => {
                        setLlmApiKey(e.target.value);
                        setClearLlmKey(false);
                      }}
                      placeholder={
                        loaded?.hasLlmApiKey
                          ? "비워두면 기존 키 유지 · 변경 시 새 키 입력"
                          : "API 키 입력 (Ollama 로컬은 비워둬도 됨)"
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setShowLlmKey((v) => !v)}
                    >
                      {showLlmKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    {loaded?.hasLlmApiKey && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => {
                          setLlmApiKey("");
                          setClearLlmKey(true);
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="auto-enrich-row">
                  <div>
                    <div className="summary-label">
                      Inbox 등록 시 백그라운드 자동 정리
                    </div>
                    <p className="muted-xs" style={{ margin: "2px 0 0" }}>
                      PWA 공유 · Bookmarklet · PDF 업로드 직후 대기 시간 없이
                      백그라운드에서 자동 정리합니다. (직접 쓴 메모는 보존)
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`rerank-switch ${autoEnrich ? "on" : "off"}`}
                    onClick={() => setAutoEnrich((v) => !v)}
                    aria-pressed={autoEnrich}
                  >
                    <span className="switch-dot" />
                    <span>자동 정리: {autoEnrich ? "ON" : "OFF"}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="settings-card-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={testingLlm || llmProvider === "none"}
                onClick={() => void handleTestLlm()}
              >
                {testingLlm ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Bot size={14} />
                )}
                LLM 연결 테스트
              </button>
              <span className="muted-xs">
                JSON 구조화 출력 응답과 지연시간을 검증합니다.
              </span>
            </div>

            {llmTestResult && (
              <div
                className={`test-banner ${llmTestResult.ok ? "ok" : "error"}`}
              >
                {llmTestResult.ok ? (
                  <CheckCircle2 size={16} />
                ) : (
                  <XCircle size={16} />
                )}
                <div>
                  <strong>
                    {llmTestResult.detail} ({llmTestResult.latencyMs}ms)
                  </strong>
                  {llmTestResult.error && (
                    <div className="test-error-msg">{llmTestResult.error}</div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 4. JINA READER & GITHUB */}
          <section id="sec-sources" className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>
                  <Globe size={17} /> 4. Jina Reader & GitHub 소스 수집
                </h2>
                <p className="muted-sm">
                  일반 웹은 Mozilla Readability로 즉시 추출하고, SPA·X/트윗처럼
                  본문이 비어 있는 페이지는 Reader Fallback으로 보완합니다.
                </p>
              </div>
            </div>

            <div className="settings-fields">
              <div className="field">
                <div className="field-label-row">
                  <label htmlFor="reader-url">
                    Web Reader Fallback Endpoint (선택)
                  </label>
                  <div className="btn-group">
                    <button
                      type="button"
                      className="ghost-link-btn"
                      onClick={() => setReaderUrl("https://r.jina.ai/")}
                    >
                      Jina Reader 프리셋 (r.jina.ai)
                    </button>
                    {readerUrl && (
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() => setReaderUrl("")}
                      >
                        비활성화
                      </button>
                    )}
                  </div>
                </div>
                <input
                  id="reader-url"
                  className="mono-input"
                  value={readerUrl}
                  onChange={(e) => setReaderUrl(e.target.value)}
                  placeholder="https://r.jina.ai/ (비워두면 Readability 단독 사용)"
                />
              </div>

              <div className="field">
                <div className="field-label-row">
                  <label htmlFor="reader-key">
                    Web Reader API Key (Jina API Key 선택)
                  </label>
                  {loaded?.hasWebReaderApiKey && !clearReaderKey && (
                    <span className="saved-key-badge">
                      저장됨: {loaded.webReaderApiKeyPreview}
                    </span>
                  )}
                </div>
                <div className="secret-input-row">
                  <input
                    id="reader-key"
                    type={showReaderKey ? "text" : "password"}
                    className="mono-input"
                    value={readerApiKey}
                    onChange={(e) => {
                      setReaderApiKey(e.target.value);
                      setClearReaderKey(false);
                    }}
                    placeholder={
                      loaded?.hasWebReaderApiKey
                        ? "비워두면 기존 키 유지"
                        : "Jina Reader 속도 제한 해제용 API 키 (선택)"
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    onClick={() => setShowReaderKey((v) => !v)}
                  >
                    {showReaderKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                  {loaded?.hasWebReaderApiKey && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => {
                        setReaderApiKey("");
                        setClearReaderKey(true);
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>

              <div className="field">
                <div className="field-label-row">
                  <label htmlFor="gh-token">
                    GitHub Personal Access Token (선택)
                  </label>
                  {loaded?.hasGithubToken && !clearGithubToken && (
                    <span className="saved-key-badge">
                      저장됨: {loaded.githubTokenPreview}
                    </span>
                  )}
                </div>
                <div className="secret-input-row">
                  <input
                    id="gh-token"
                    type={showGithubToken ? "text" : "password"}
                    className="mono-input"
                    value={githubToken}
                    onChange={(e) => {
                      setGithubToken(e.target.value);
                      setClearGithubToken(false);
                    }}
                    placeholder={
                      loaded?.hasGithubToken
                        ? "비워두면 기존 토큰 유지"
                        : "ghp_... (미설정 시 시간당 60회, 설정 시 5,000회 & 비공개 레포 지원)"
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    onClick={() => setShowGithubToken((v) => !v)}
                  >
                    {showGithubToken ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                  {loaded?.hasGithubToken && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => {
                        setGithubToken("");
                        setClearGithubToken(true);
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 4. REMOTE MCP, BOOKMARKLET & CLIENT AUTH */}
          <section id="sec-clients" className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>
                  <Terminal size={17} /> 5. 원격 MCP · Bookmarklet · 브라우저 인증
                </h2>
                <p className="muted-sm">
                  AI 클라이언트(Claude, Cursor, Antigravity)와 브라우저 북마크바를
                  이 서버에 연결합니다.
                </p>
              </div>
            </div>

            <div className="settings-fields">
              <div className="two-col-fields">
                <div className="field">
                  <label htmlFor="client-origin">
                    외부 접속 서버 주소 (MCP & Bookmarklet 생성용)
                  </label>
                  <input
                    id="client-origin"
                    className="mono-input"
                    value={serverOrigin}
                    onChange={(e) => setServerOrigin(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="client-token">
                    <KeyRound size={12} /> 이 브라우저의 Bearer API Token
                  </label>
                  <div className="secret-input-row">
                    <input
                      id="client-token"
                      type={showClientToken ? "text" : "password"}
                      className="mono-input"
                      value={clientToken}
                      onChange={(e) => setClientToken(e.target.value)}
                      placeholder="서버에 API_TOKEN 설정 시 입력"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setShowClientToken((v) => !v)}
                    >
                      {showClientToken ? (
                        <EyeOff size={15} />
                      ) : (
                        <Eye size={15} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setSavedToken(clientToken);
                        onSettingsUpdated();
                        onNotify("success", "브라우저 API 토큰을 저장했습니다");
                      }}
                    >
                      적용
                    </button>
                  </div>
                </div>
              </div>

              <div className="code-panel">
                <div className="code-panel-head">
                  <span>MCP 클라이언트 설정 (Streamable HTTP)</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() =>
                      void copyText("mcp", mcpConfigJson, "MCP 설정 JSON")
                    }
                  >
                    {copiedId === "mcp" ? (
                      <Check size={13} />
                    ) : (
                      <Copy size={13} />
                    )}
                    {copiedId === "mcp" ? "복사됨" : "복사"}
                  </button>
                </div>
                <pre className="code-pre">{mcpConfigJson}</pre>
              </div>

              <div className="bookmarklet-strip">
                <div>
                  <div className="summary-label">
                    <BookmarkPlus size={14} /> 원클릭 브라우저 Bookmarklet
                  </div>
                  <p className="muted-xs" style={{ margin: "4px 0 0" }}>
                    우측 버튼을 북마크바로 드래그하면 어떤 웹페이지에서든 현재
                    URL과 드래그한 하이라이트를 Inbox로 보냅니다.
                  </p>
                </div>
                <div className="btn-group">
                  <a
                    href={bookmarkletCode}
                    className="btn btn-primary"
                    onClick={(e) => e.preventDefault()}
                    draggable
                  >
                    + Save to Weft
                  </a>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() =>
                      void copyText("bm", bookmarkletCode, "Bookmarklet 코드")
                    }
                  >
                    {copiedId === "bm" ? (
                      <Check size={13} />
                    ) : (
                      <Copy size={13} />
                    )}
                    코드 복사
                  </button>
                </div>
              </div>
            </div>
          </section>

          <div className="settings-sticky-save">
            <span className="muted-sm">
              {loaded?.updatedAt
                ? `마지막 저장: ${new Date(loaded.updatedAt).toLocaleString("ko-KR")}`
                : "현재 환경 변수(.env) 기본값으로 동작 중"}
            </span>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={() => void handleSaveAll()}
            >
              {saving ? (
                <RefreshCw size={14} className="spin" />
              ) : (
                <Save size={14} />
              )}
              변경사항 저장 및 즉시 적용
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
