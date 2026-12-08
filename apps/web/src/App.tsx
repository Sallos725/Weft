import {
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  BookOpen,
  KeyRound,
  Layers,
  Network,
  Plus,
  Search,
  Sparkles,
  StickyNote,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, getSavedToken, setSavedToken } from "./api";
import { BookmarkletModal } from "./components/BookmarkletModal";
import { GraphView } from "./components/GraphView";
import { ItemDetailModal } from "./components/ItemDetailModal";
import type {
  GraphData,
  HealthInfo,
  ItemKind,
  ItemStatus,
  ItemSummary,
  PipelineSuggestion,
  SearchResult,
} from "./types";

type ActiveTab = "archive" | "graph" | "pipeline";

const KIND_TABS: Array<{ value: ItemKind | ""; label: string }> = [
  { value: "", label: "전체" },
  { value: "github_repo", label: "GitHub" },
  { value: "paper", label: "Paper" },
  { value: "article", label: "Article" },
  { value: "video", label: "Video" },
  { value: "bookmark", label: "Bookmark" },
  { value: "note", label: "Note" },
];

const STATUS_TABS: Array<{ value: ItemStatus | ""; label: string }> = [
  { value: "", label: "모든 상태" },
  { value: "inbox", label: "Inbox" },
  { value: "watching", label: "Watching" },
  { value: "tried", label: "Tried" },
  { value: "integrated", label: "Integrated" },
  { value: "archived", label: "Archived" },
];

export function App() {
  const [tab, setTab] = useState<ActiveTab>("archive");
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [tokenInput, setTokenInput] = useState(getSavedToken());
  const [showTokenBox, setShowTokenBox] = useState(false);
  const [showBookmarklet, setShowBookmarklet] = useState(false);

  const [items, setItems] = useState<ItemSummary[]>([]);
  const [allTags, setAllTags] = useState<Array<{ name: string; count: number }>>(
    [],
  );
  const [graph, setGraph] = useState<GraphData>({ nodes: [], edges: [] });

  const [kindFilter, setKindFilter] = useState<ItemKind | "">("");
  const [statusFilter, setStatusFilter] = useState<ItemStatus | "">("");
  const [tagFilter, setTagFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [useRerank, setUseRerank] = useState(true);
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null);

  const [captureMode, setCaptureMode] = useState<"url" | "note">("url");
  const [quickUrl, setQuickUrl] = useState("");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickWhy, setQuickWhy] = useState("");
  const [submittingInbox, setSubmittingInbox] = useState(false);

  const [pipelineQuery, setPipelineQuery] = useState("");
  const [pipelineResult, setPipelineResult] = useState<PipelineSuggestion | null>(
    null,
  );
  const [pipelineLoading, setPipelineLoading] = useState(false);

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showTopBtn, setShowTopBtn] = useState(false);

  const refreshData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, itemRes, tagRes, graphRes] = await Promise.all([
        api.health(),
        api.listItems({
          kind: kindFilter,
          status: statusFilter,
          tag: tagFilter || undefined,
        }),
        api.listTags(),
        api.getGraph(),
      ]);
      setHealth(h);
      setItems(itemRes.items);
      setAllTags(tagRes.tags);
      setGraph(graphRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [kindFilter, statusFilter, tagFilter]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    const onScroll = () => setShowTopBtn(window.scrollY > 360);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleSaveToken = (e: FormEvent) => {
    e.preventDefault();
    setSavedToken(tokenInput);
    setShowTokenBox(false);
    void refreshData();
  };

  const handleQuickAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (captureMode === "url" && !quickUrl.trim()) return;
    if (captureMode === "note" && !quickTitle.trim() && !quickWhy.trim()) return;

    setSubmittingInbox(true);
    setError(null);
    try {
      if (captureMode === "url") {
        await api.addInbox({
          url: quickUrl.trim(),
          whyInteresting: quickWhy.trim(),
        });
        setQuickUrl("");
        setQuickWhy("");
      } else {
        await api.addInbox({
          kind: "note",
          title: quickTitle.trim() || "Quick Note",
          whyInteresting: quickWhy.trim(),
          notes: quickWhy.trim(),
        });
        setQuickTitle("");
        setQuickWhy("");
      }
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save item");
    } finally {
      setSubmittingInbox(false);
    }
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { results } = await api.search(searchQuery.trim(), useRerank, {
        kind: kindFilter,
        status: statusFilter,
      });
      setSearchResults(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setLoading(false);
    }
  };

  const handleSuggestPipeline = async (e: FormEvent) => {
    e.preventDefault();
    if (!pipelineQuery.trim()) return;
    setPipelineLoading(true);
    setError(null);
    try {
      const res = await api.suggestPipeline(pipelineQuery.trim());
      setPipelineResult(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Pipeline suggestion failed",
      );
    } finally {
      setPipelineLoading(false);
    }
  };

  const displayedCards: Array<{
    item: ItemSummary;
    searchMeta?: Omit<SearchResult, "item">;
  }> = searchResults
    ? searchResults.map((r) => ({
        item: r.item,
        searchMeta: {
          score: r.score,
          rrfScore: r.rrfScore,
          rerankScore: r.rerankScore,
          matchedChannels: r.matchedChannels,
        },
      }))
    : items.map((item) => ({ item }));

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <BookOpen size={20} />
          <span>Repo Subscriber</span>
          {health && (
            <span className="chip-static">
              emb:{health.embeddingProvider} · rrk:{health.rerankerProvider}
              {health.readerFallbackEnabled ? " · reader:ON" : ""}
            </span>
          )}
        </div>

        <nav className="nav-tabs" aria-label="Main views">
          <button
            type="button"
            className={`nav-tab ${tab === "archive" ? "active" : ""}`}
            onClick={() => {
              setTab("archive");
              window.scrollTo({ top: 0 });
            }}
          >
            <Layers size={15} /> Archive ({items.length})
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "graph" ? "active" : ""}`}
            onClick={() => {
              setTab("graph");
              window.scrollTo({ top: 0 });
            }}
          >
            <Network size={15} /> Graph ({graph.edges.length})
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "pipeline" ? "active" : ""}`}
            onClick={() => {
              setTab("pipeline");
              window.scrollTo({ top: 0 });
            }}
          >
            <Sparkles size={15} /> Pipeline
          </button>
        </nav>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowBookmarklet(true)}
          >
            <BookmarkPlus size={14} /> Bookmarklet
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowTokenBox((v) => !v)}
          >
            <KeyRound size={14} /> API Token
          </button>
        </div>
      </header>

      {showTokenBox && (
        <form className="token-bar" onSubmit={handleSaveToken}>
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Bearer API_TOKEN (서버 인증 사용 시)"
          />
          <button type="submit" className="btn btn-primary btn-sm">
            적용
          </button>
        </form>
      )}

      {error && <div className="alert-error global-alert">{error}</div>}

      <main className="main-content">
        {tab === "archive" && (
          <>
            <form className="quick-add-wrapper" onSubmit={handleQuickAdd}>
              <div className="capture-mode-switch">
                <button
                  type="button"
                  className={`btn btn-pill ${captureMode === "url" ? "active" : ""}`}
                  onClick={() => setCaptureMode("url")}
                >
                  <Plus size={13} /> URL (GitHub · 논문 · 블로그 · 영상)
                </button>
                <button
                  type="button"
                  className={`btn btn-pill ${captureMode === "note" ? "active" : ""}`}
                  onClick={() => setCaptureMode("note")}
                >
                  <StickyNote size={13} /> 자유 메모 (Note)
                </button>
              </div>

              <div className="quick-add-bar">
                {captureMode === "url" ? (
                  <input
                    value={quickUrl}
                    onChange={(e) => setQuickUrl(e.target.value)}
                    placeholder="GitHub / arXiv / YouTube / 블로그 URL (예: shitagaki-lab/see-through)"
                  />
                ) : (
                  <input
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    placeholder="메모 제목 (예: Live2D 자동화 파이프라인 아이디어)"
                  />
                )}
                <input
                  value={quickWhy}
                  onChange={(e) => setQuickWhy(e.target.value)}
                  placeholder={
                    captureMode === "url"
                      ? "왜 재밌었는지 한 줄 메모 (선택)"
                      : "메모 내용 (나중에 다른 레포·글과 그래프로 연결 가능)"
                  }
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    submittingInbox ||
                    (captureMode === "url"
                      ? !quickUrl.trim()
                      : !quickTitle.trim() && !quickWhy.trim())
                  }
                >
                  <Plus size={15} /> {captureMode === "url" ? "Inbox 추가" : "메모 저장"}
                </button>
              </div>
            </form>

            <section className="search-controls">
              <form className="search-form" onSubmit={handleSearch}>
                <Search size={16} className="search-icon" />
                <input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchResults(null);
                  }}
                  placeholder="한/영 통합 검색 (예: 단일 일러스트에서 Live2D 자동화 관련 레포·논문·사용기)"
                />
                <button
                  type="button"
                  className={`btn btn-toggle ${useRerank ? "on" : "off"}`}
                  onClick={() => setUseRerank((prev) => !prev)}
                  aria-pressed={useRerank}
                >
                  Rerank: {useRerank ? "ON" : "OFF"}
                </button>
                <button type="submit" className="btn btn-secondary">
                  검색
                </button>
                {searchResults && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setSearchQuery("");
                      setSearchResults(null);
                    }}
                  >
                    초기화
                  </button>
                )}
              </form>

              <div className="filter-row">
                <div className="status-pills">
                  {KIND_TABS.map((k) => (
                    <button
                      key={k.label}
                      type="button"
                      className={`btn btn-pill ${kindFilter === k.value ? "active" : ""}`}
                      onClick={() => setKindFilter(k.value)}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>

                <div className="filter-selects">
                  <select
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as ItemStatus | "")
                    }
                    aria-label="Filter by status"
                  >
                    {STATUS_TABS.map((s) => (
                      <option key={s.label} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>

                  {allTags.length > 0 && (
                    <select
                      value={tagFilter}
                      onChange={(e) => setTagFilter(e.target.value)}
                      aria-label="Filter by tag"
                    >
                      <option value="">모든 태그</option>
                      {allTags.map((t) => (
                        <option key={t.name} value={t.name}>
                          #{t.name} ({t.count})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </section>

            <section className="card-grid" aria-live="polite">
              {loading && displayedCards.length === 0 && (
                <p className="muted">불러오는 중...</p>
              )}
              {!loading && displayedCards.length === 0 && (
                <div className="empty-state">
                  <p>아카이브가 비어 있습니다.</p>
                  <p className="muted">
                    GitHub 레포, 논문(arXiv), 기술 블로그, 유튜브, 자유 메모를
                    상단 입력창·Bookmarklet·원격 MCP(<code>inspect_url</code> →{" "}
                    <code>save_item</code>)로 추가해보세요.
                  </p>
                </div>
              )}

              {displayedCards.map(({ item, searchMeta }) => (
                <article key={item.id} className="repo-card">
                  <div className="card-head">
                    <button
                      type="button"
                      className="card-title-btn"
                      onClick={() => setSelectedItemId(item.id)}
                    >
                      {item.title}
                    </button>
                    <div className="badge-group">
                      <span className={`chip-static kind-${item.kind}`}>
                        {item.kind}
                      </span>
                      <span className={`chip-static status-${item.status}`}>
                        {item.status}
                      </span>
                    </div>
                  </div>

                  <p className="card-summary">
                    {item.summary || item.description || "(요약 대기 중 — inbox)"}
                  </p>

                  {(item.inputs.length > 0 || item.outputs.length > 0) && (
                    <div className="io-box">
                      <span>{item.inputs.join(", ") || "any"}</span>
                      <ArrowRight size={13} />
                      <span>{item.outputs.join(", ") || "any"}</span>
                    </div>
                  )}

                  {item.whyInteresting && (
                    <p className="why-note">
                      <strong>Why:</strong> {item.whyInteresting}
                    </p>
                  )}

                  {searchMeta && (
                    <div className="score-row">
                      <span className="chip-static">
                        score {searchMeta.score.toFixed(3)}
                      </span>
                      {searchMeta.matchedChannels.map((ch) => (
                        <span key={ch} className="chip-static">
                          {ch}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="card-foot">
                    <div className="tag-list">
                      {item.tags.slice(0, 5).map((tag) => (
                        <span key={tag} className="chip-static">
                          #{tag}
                        </span>
                      ))}
                    </div>
                    <span className="muted stars">
                      {typeof item.metadata.stars === "number"
                        ? `★ ${item.metadata.stars.toLocaleString()}`
                        : item.metadata.siteName ?? ""}
                    </span>
                  </div>
                </article>
              ))}
            </section>
          </>
        )}

        {tab === "graph" && (
          <GraphView
            graph={graph}
            onSelectItem={(item) => setSelectedItemId(item.id)}
          />
        )}

        {tab === "pipeline" && (
          <section className="pipeline-section">
            <form className="search-form" onSubmit={handleSuggestPipeline}>
              <Sparkles size={16} className="search-icon" />
              <input
                value={pipelineQuery}
                onChange={(e) => setPipelineQuery(e.target.value)}
                placeholder="목표 또는 시작 아이템 입력 (예: 단일 일러스트에서 Live2D 자동화, 또는 shitagaki-lab/see-through)"
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={pipelineLoading || !pipelineQuery.trim()}
              >
                파이프라인 탐색
              </button>
            </form>

            {pipelineLoading && <p className="muted">파이프라인 분석 중...</p>}

            {pipelineResult && (
              <div className="pipeline-results">
                <div className="pipeline-block">
                  <h3>명시적 연결 경로 (Graph Paths)</h3>
                  {pipelineResult.explicitPaths.length === 0 ? (
                    <p className="muted">
                      아직 등록된 멀티홉 연결 경로가 없습니다.
                    </p>
                  ) : (
                    pipelineResult.explicitPaths.map((path, idx) => (
                      <div key={idx} className="pipeline-chain">
                        {path.map((step, sIdx) => (
                          <div key={step.item.id} className="chain-node">
                            {sIdx > 0 && (
                              <span className="chain-arrow">
                                <ArrowRight size={14} />{" "}
                                {step.viaRelation?.relationType}
                              </span>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setSelectedItemId(step.item.id)}
                            >
                              [{step.item.kind}] {step.item.title}
                            </button>
                          </div>
                        ))}
                      </div>
                    ))
                  )}
                </div>

                <div className="pipeline-block">
                  <h3>I/O 기반 잠재 연결 추천 (Inferred Cross-Match)</h3>
                  {pipelineResult.inferredConnections.length === 0 ? (
                    <p className="muted">매칭된 I/O 연결 후보가 없습니다.</p>
                  ) : (
                    pipelineResult.inferredConnections.map((conn) => (
                      <div
                        key={`${conn.from.id}-${conn.to.id}`}
                        className="inferred-row"
                      >
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setSelectedItemId(conn.from.id)}
                        >
                          {conn.from.title}
                        </button>
                        <span className="chip-static">
                          {conn.matchedOutputs.join(", ") || "output"} →{" "}
                          {conn.matchedInputs.join(", ") || "input"} (
                          {(conn.similarity * 100).toFixed(0)}%)
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setSelectedItemId(conn.to.id)}
                        >
                          {conn.to.title}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {selectedItemId && (
        <ItemDetailModal
          itemId={selectedItemId}
          allItems={graph.nodes}
          onClose={() => setSelectedItemId(null)}
          onChanged={() => void refreshData()}
        />
      )}

      {showBookmarklet && (
        <BookmarkletModal onClose={() => setShowBookmarklet(false)} />
      )}

      {showTopBtn && (
        <button
          type="button"
          className="btn btn-primary back-to-top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Back to top"
        >
          <ArrowUp size={16} /> Top
        </button>
      )}
    </div>
  );
}
