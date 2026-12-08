import {
  ArrowRight,
  ArrowUp,
  Download,
  ExternalLink,
  Hash,
  Inbox,
  LayoutGrid,
  Link2,
  List,
  Loader2,
  Menu,
  Moon,
  Network,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "./api";
import { GraphView } from "./components/GraphView";
import { ItemDetailDrawer } from "./components/ItemDetailDrawer";
import { KIND_META, KindIcon } from "./components/KindBadge";
import { PipelineView } from "./components/PipelineView";
import { QuickCaptureModal } from "./components/QuickCaptureModal";
import { SettingsView } from "./components/SettingsView";
import { type ToastMessage, ToastStack } from "./components/Toast";
import { WeftLogo } from "./components/WeftLogo";
import type {
  GraphData,
  HealthInfo,
  ItemKind,
  ItemStatus,
  ItemSummary,
  SearchResult,
} from "./types";

type ActiveView = "archive" | "inbox" | "graph" | "pipeline" | "settings";
type LayoutMode = "grid" | "list";
type ThemeMode = "dark" | "light";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const ALL_KINDS: ItemKind[] = [
  "github_repo",
  "paper",
  "article",
  "video",
  "bookmark",
  "note",
];

const STATUS_OPTIONS: Array<{ value: ItemStatus | ""; label: string }> = [
  { value: "", label: "모든 상태" },
  { value: "inbox", label: "Inbox" },
  { value: "watching", label: "Watching" },
  { value: "tried", label: "Tried" },
  { value: "integrated", label: "Integrated" },
  { value: "archived", label: "Archived" },
];

export function App() {
  const [view, setView] = useState<ActiveView>("archive");
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("grid");
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem("weft_theme");
    return saved === "light" ? "light" : "dark";
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [allItems, setAllItems] = useState<ItemSummary[]>([]);
  const [filteredItems, setFilteredItems] = useState<ItemSummary[]>([]);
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
  const [searching, setSearching] = useState(false);

  const [captureOpen, setCaptureOpen] = useState(false);
  const [capturePresetUrl, setCapturePresetUrl] = useState("");
  const [capturePresetWhy, setCapturePresetWhy] = useState("");
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [batchEnriching, setBatchEnriching] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [showTopBtn, setShowTopBtn] = useState(false);

  const mainRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("weft_theme", theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "light" ? "#fafaf9" : "#09090b");
    }
  }, [theme]);

  // Listen for PWA installability prompt
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // Handle PWA share_target (/share?url=...&text=...&title=...) & app shortcuts
  useEffect(() => {
    const { pathname, search } = window.location;
    const params = new URLSearchParams(search);

    if (pathname === "/share") {
      const rawUrl = params.get("url") ?? "";
      const rawText = params.get("text") ?? "";
      const rawTitle = params.get("title") ?? "";
      const urlInText = rawText.match(/https?:\/\/[^\s]+/i)?.[0] ?? "";
      const resolvedUrl = rawUrl || urlInText;
      const leftoverNote = rawText.replace(urlInText, "").trim() || rawTitle;

      setCapturePresetUrl(resolvedUrl);
      setCapturePresetWhy(leftoverNote);
      setCaptureOpen(true);
      window.history.replaceState({}, "", "/");
    } else if (params.get("action") === "capture") {
      setCapturePresetUrl("");
      setCapturePresetWhy("");
      setCaptureOpen(true);
      window.history.replaceState({}, "", "/");
    } else if (params.get("view") === "inbox") {
      setView("inbox");
      window.history.replaceState({}, "", "/");
    }
  }, []);

  const notify = useCallback(
    (
      tone: "success" | "error" | "info",
      title: string,
      description?: string,
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, description }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    [],
  );

  const effectiveStatus: ItemStatus | "" =
    view === "inbox" ? "inbox" : statusFilter;

  const refreshData = useCallback(
    async (preserveScroll = true) => {
      const prevScroll = preserveScroll ? mainRef.current?.scrollTop ?? 0 : 0;
      setLoading(true);
      try {
        const [h, filteredRes, tagRes, graphRes] = await Promise.all([
          api.health(),
          api.listItems({
            kind: kindFilter,
            status: effectiveStatus,
            tag: tagFilter || undefined,
          }),
          api.listTags(),
          api.getGraph(),
        ]);
        setHealth(h);
        setFilteredItems(filteredRes.items);
        setAllTags(tagRes.tags);
        setGraph(graphRes);
        setAllItems(graphRes.nodes);

        if (preserveScroll) {
          requestAnimationFrame(() => {
            if (mainRef.current) mainRef.current.scrollTop = prevScroll;
          });
        }
      } catch (err) {
        notify(
          "error",
          "데이터를 불러오지 못했습니다",
          err instanceof Error ? err.message : undefined,
        );
      } finally {
        setLoading(false);
      }
    },
    [kindFilter, effectiveStatus, tagFilter, notify],
  );

  useEffect(() => {
    void refreshData(true);
  }, [refreshData]);

  // Global keyboard shortcuts: Cmd/Ctrl+K or / -> Search, N -> Quick Capture
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (view !== "archive" && view !== "inbox") setView("archive");
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }

      if (inInput) return;

      if (e.key === "/") {
        e.preventDefault();
        if (view !== "archive" && view !== "inbox") setView("archive");
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key.toLowerCase() === "n" && !captureOpen && !selectedItemId) {
        e.preventDefault();
        setCapturePresetUrl("");
        setCaptureOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, captureOpen, selectedItemId]);

  const navigateTo = (nextView: ActiveView) => {
    setView(nextView);
    setSidebarOpen(false);
    setSearchResults(null);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    setSearching(true);
    try {
      const { results } = await api.search(searchQuery.trim(), useRerank, {
        kind: kindFilter,
        status: effectiveStatus,
      });
      setSearchResults(results);
    } catch (err) {
      notify(
        "error",
        "검색 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSearching(false);
    }
  };

  const kindCounts = useMemo(() => {
    const counts: Record<ItemKind, number> = {
      github_repo: 0,
      paper: 0,
      article: 0,
      video: 0,
      bookmark: 0,
      note: 0,
    };
    for (const item of allItems) {
      counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    }
    return counts;
  }, [allItems]);

  const inboxCount = useMemo(
    () => allItems.filter((i) => i.status === "inbox").length,
    [allItems],
  );

  const relationCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const edge of graph.edges) {
      map.set(edge.sourceItemId, (map.get(edge.sourceItemId) ?? 0) + 1);
      map.set(edge.targetItemId, (map.get(edge.targetItemId) ?? 0) + 1);
    }
    return map;
  }, [graph.edges]);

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
    : filteredItems.map((item) => ({ item }));

  const hasActiveFilters = Boolean(
    kindFilter || (view === "archive" && statusFilter) || tagFilter || searchResults,
  );

  const clearFilters = () => {
    setKindFilter("");
    setStatusFilter("");
    setTagFilter("");
    setSearchQuery("");
    setSearchResults(null);
  };

  const openQuickCapture = (presetUrl = "", presetWhy = "") => {
    setCapturePresetUrl(presetUrl);
    setCapturePresetWhy(presetWhy);
    setCaptureOpen(true);
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      notify("success", "Weft 앱을 설치했습니다");
    }
    setInstallPrompt(null);
  };

  const handleEnrichInboxBatch = async () => {
    if (health && health.llmProvider === "none") {
      notify(
        "info",
        "자동 정리 LLM이 아직 설정되지 않았습니다",
        "설정 → 자동 정리 LLM에서 Gemini/Ollama/OpenAI 등을 연결해주세요.",
      );
      navigateTo("settings");
      return;
    }
    setBatchEnriching(true);
    try {
      const res = await api.enrichInboxBatch(10);
      notify(
        "success",
        `Inbox AI 정리 완료 (${res.enriched}/${res.total}건)`,
        res.failed > 0 ? `${res.failed}건 실패` : undefined,
      );
      await refreshData(true);
    } catch (err) {
      notify(
        "error",
        "Inbox 일괄 정리 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setBatchEnriching(false);
    }
  };

  const engineNeedsSetup =
    health !== null &&
    (health.embeddingProvider === "mock" || health.rerankerProvider === "none");

  return (
    <div className="workspace-shell">
      {sidebarOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <WeftLogo size={18} />
          </div>
          <div className="brand-copy">
            <span className="brand-title">Weft</span>
            <span className="brand-sub">Knowledge Archive</span>
          </div>
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
          >
            <X size={16} />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary sidebar-cta"
          onClick={() => openQuickCapture()}
        >
          <Plus size={15} />
          <span>새 아이템 캡처</span>
          <kbd className="kbd-hint">N</kbd>
        </button>

        <div className="sidebar-scroll">
          <nav className="sidebar-nav" aria-label="Primary navigation">
            <button
              type="button"
              className={`nav-item ${view === "archive" ? "active" : ""}`}
              onClick={() => navigateTo("archive")}
            >
              <LayoutGrid size={15} />
              <span>Archive</span>
              <span className="nav-count">{allItems.length}</span>
            </button>

            <button
              type="button"
              className={`nav-item ${view === "inbox" ? "active" : ""}`}
              onClick={() => navigateTo("inbox")}
            >
              <Inbox size={15} />
              <span>Inbox</span>
              {inboxCount > 0 && (
                <span className="nav-count accent">{inboxCount}</span>
              )}
            </button>

            <button
              type="button"
              className={`nav-item ${view === "graph" ? "active" : ""}`}
              onClick={() => navigateTo("graph")}
            >
              <Network size={15} />
              <span>Knowledge Graph</span>
              <span className="nav-count">{graph.edges.length}</span>
            </button>

            <button
              type="button"
              className={`nav-item ${view === "pipeline" ? "active" : ""}`}
              onClick={() => navigateTo("pipeline")}
            >
              <Sparkles size={15} />
              <span>Pipeline Studio</span>
            </button>
          </nav>

          <div className="sidebar-section">
            <div className="sidebar-section-label">콘텐츠 종류</div>
            <div className="sidebar-filter-list">
              {ALL_KINDS.map((kind) => {
                const active = kindFilter === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    className={`sidebar-filter-btn ${active ? "active" : ""}`}
                    onClick={() => {
                      setKindFilter(active ? "" : kind);
                      if (view !== "archive" && view !== "inbox") {
                        setView("archive");
                      }
                    }}
                  >
                    <span
                      className="kind-dot"
                      style={{ backgroundColor: KIND_META[kind].color }}
                    />
                    <span>{KIND_META[kind].label}</span>
                    <span className="nav-count">{kindCounts[kind]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {allTags.length > 0 && (
            <div className="sidebar-section">
              <div className="sidebar-section-label">태그</div>
              <div className="sidebar-tags">
                {allTags.slice(0, 14).map((t) => {
                  const active = tagFilter === t.name;
                  return (
                    <button
                      key={t.name}
                      type="button"
                      className={`sidebar-tag-chip ${active ? "active" : ""}`}
                      onClick={() => {
                        setTagFilter(active ? "" : t.name);
                        if (view !== "archive" && view !== "inbox") {
                          setView("archive");
                        }
                      }}
                    >
                      <Hash size={10} />
                      {t.name}
                      <span className="tag-cnt">{t.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="sidebar-footer">
          {health && (
            <button
              type="button"
              className={`engine-status-card ${engineNeedsSetup ? "needs-setup" : ""}`}
              onClick={() => navigateTo("settings")}
            >
              <div className="engine-status-head">
                <span>AI 엔진 상태</span>
                {engineNeedsSetup ? (
                  <span className="setup-badge">설정 필요</span>
                ) : (
                  <span className="ready-badge">Active</span>
                )}
              </div>
              <div className="engine-status-line">
                <span
                  className={`mini-dot ${health.embeddingProvider === "mock" ? "warn" : "ok"}`}
                />
                <span>Emb: {health.embeddingProvider}</span>
              </div>
              <div className="engine-status-line">
                <span
                  className={`mini-dot ${health.rerankerProvider === "none" ? "idle" : "ok"}`}
                />
                <span>Rerank: {health.rerankerProvider}</span>
              </div>
              <div className="engine-status-line">
                <span
                  className={`mini-dot ${health.llmProvider === "none" ? "idle" : "ok"}`}
                />
                <span>LLM: {health.llmProvider}</span>
              </div>
            </button>
          )}

          {installPrompt && (
            <button
              type="button"
              className="btn btn-secondary btn-sm install-pwa-btn"
              onClick={() => void handleInstallPwa()}
            >
              <Download size={14} /> 앱으로 설치 (PWA)
            </button>
          )}

          <div className="sidebar-bottom-row">
            <button
              type="button"
              className={`nav-item compact ${view === "settings" ? "active" : ""}`}
              onClick={() => navigateTo("settings")}
            >
              <Settings size={15} />
              <span>설정</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-xs theme-toggle-btn"
              onClick={() =>
                setTheme((prev) => (prev === "dark" ? "light" : "dark"))
              }
              title="다크/라이트 테마 전환"
            >
              {theme === "dark" ? <Moon size={13} /> : <Sun size={13} />}
              <span>{theme === "dark" ? "Dark" : "Light"}</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="command-header">
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation menu"
          >
            <Menu size={18} />
          </button>

          {view === "archive" || view === "inbox" ? (
            <>
              <form className="command-search" onSubmit={handleSearch}>
                <Search size={15} className="search-lead-icon" />
                <input
                  ref={searchInputRef}
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchResults(null);
                  }}
                  placeholder="한/영 하이브리드 검색 · 제목, 태그, 저장 이유, I/O 포맷으로 탐색"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setSearchQuery("");
                      setSearchResults(null);
                      searchInputRef.current?.focus();
                    }}
                    aria-label="검색어 지우기"
                  >
                    <X size={14} />
                  </button>
                ) : (
                  <kbd className="kbd-hint subtle">⌘K</kbd>
                )}

                <button
                  type="button"
                  className={`rerank-switch ${useRerank ? "on" : "off"}`}
                  onClick={() => setUseRerank((prev) => !prev)}
                  aria-pressed={useRerank}
                  title="검색 시 Cross-Encoder Reranker 사용 여부"
                >
                  <span className="switch-dot" />
                  <span>
                    Rerank:{" "}
                    {useRerank
                      ? `ON${health && health.rerankerProvider !== "none" ? ` (${health.rerankerProvider})` : ""}`
                      : "OFF"}
                  </span>
                </button>

                <button
                  type="submit"
                  className="btn btn-secondary btn-sm"
                  disabled={searching}
                >
                  {searching ? "검색 중..." : "검색"}
                </button>
              </form>

              <div className="header-controls">
                {view === "archive" && (
                  <select
                    className="header-select"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as ItemStatus | "")
                    }
                    aria-label="상태 필터"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}

                <div
                  className="segmented-control compact"
                  role="group"
                  aria-label="보기 방식"
                >
                  <button
                    type="button"
                    className={`seg-btn ${layoutMode === "grid" ? "active" : ""}`}
                    onClick={() => setLayoutMode("grid")}
                    title="카드 뷰"
                  >
                    <LayoutGrid size={14} />
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${layoutMode === "list" ? "active" : ""}`}
                    onClick={() => setLayoutMode("list")}
                    title="리스트 뷰"
                  >
                    <List size={14} />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="header-view-title">
              <span>
                {view === "graph" && "Knowledge Graph"}
                {view === "pipeline" && "Pipeline Studio"}
                {view === "settings" && "Settings Studio"}
              </span>
            </div>
          )}
        </header>

        <main
          className="main-scroll"
          ref={mainRef}
          onScroll={(e) => setShowTopBtn(e.currentTarget.scrollTop > 380)}
        >
          {(view === "archive" || view === "inbox") && (
            <div className="archive-container">
              <div className="archive-subheader">
                <div>
                  <h1>
                    {view === "inbox" ? "Inbox (정리 대기열)" : "Knowledge Archive"}
                  </h1>
                  <p className="muted-sm">
                    {searchResults
                      ? `"${searchQuery}" 검색 결과 ${searchResults.length}건`
                      : view === "inbox"
                        ? "Bookmarklet · 웹 UI로 빠르게 던져둔 미정리 아이템입니다. AI 채팅에서 list_inbox로 일괄 정리할 수 있습니다."
                        : `총 ${displayedCards.length}개의 지식 아이템이 표시되고 있습니다.`}
                  </p>
                </div>

                <div className="btn-group">
                  {view === "inbox" && inboxCount > 0 && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={batchEnriching}
                      onClick={() => void handleEnrichInboxBatch()}
                    >
                      {batchEnriching ? (
                        <Loader2 size={13} className="spin" />
                      ) : (
                        <Sparkles size={13} />
                      )}
                      {batchEnriching
                        ? "AI 정리 중..."
                        : `Inbox 일괄 AI 정리 (${Math.min(inboxCount, 10)})`}
                    </button>
                  )}
                  {hasActiveFilters && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={clearFilters}
                    >
                      <X size={13} /> 필터 초기화
                    </button>
                  )}
                </div>
              </div>

              {loading && displayedCards.length === 0 ? (
                <div className="skeleton-grid">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="skeleton-card" />
                  ))}
                </div>
              ) : displayedCards.length === 0 ? (
                <div className="empty-hero">
                  <div className="empty-icon-wrap">
                    <WeftLogo size={28} />
                  </div>
                  <h2>
                    {hasActiveFilters
                      ? "조건에 맞는 아이템이 없습니다"
                      : view === "inbox"
                        ? "Inbox가 깨끗하게 비었습니다"
                        : "나만의 AI 아카식 레코드를 시작해보세요"}
                  </h2>
                  <p className="muted">
                    GitHub 레포지토리, arXiv 논문, 기술 블로그, 유튜브, 자유
                    메모를 한 곳에 모아두고 <strong>왜 재밌었는지</strong>와{" "}
                    <strong>I/O 파이프라인 관계</strong>로 연결하세요.
                  </p>
                  <div className="btn-group centered">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => openQuickCapture()}
                    >
                      <Plus size={15} /> 새 아이템 캡처
                    </button>
                    {engineNeedsSetup && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => navigateTo("settings")}
                      >
                        <SlidersHorizontal size={14} /> 임베딩 · 리랭커 설정하기
                      </button>
                    )}
                  </div>
                </div>
              ) : layoutMode === "grid" ? (
                <section className="card-grid" aria-live="polite">
                  {displayedCards.map(({ item, searchMeta }) => {
                    const relCount = relationCountMap.get(item.id) ?? 0;
                    return (
                      <article key={item.id} className="item-card">
                        <div className="item-card-top">
                          <span className={`kind-chip kind-${item.kind}`}>
                            <KindIcon kind={item.kind} size={11} />
                            {KIND_META[item.kind].label}
                          </span>
                          <div className="item-card-top-right">
                            <span
                              className={`status-chip status-${item.status}`}
                            >
                              {item.status}
                            </span>
                            {item.url && (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="icon-btn"
                                title="원본 링크 열기"
                              >
                                <ExternalLink size={13} />
                              </a>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          className="item-title-btn"
                          onClick={() => setSelectedItemId(item.id)}
                        >
                          {item.title}
                        </button>

                        <p className="item-summary">
                          {item.summary ||
                            item.description ||
                            "아직 AI 요약이 채워지지 않았습니다."}
                        </p>

                        {(item.inputs.length > 0 || item.outputs.length > 0) && (
                          <div className="io-flow-pill">
                            <span>{item.inputs.join(", ") || "any"}</span>
                            <ArrowRight size={12} />
                            <span>{item.outputs.join(", ") || "any"}</span>
                          </div>
                        )}

                        {item.whyInteresting && (
                          <div className="why-callout">
                            {item.whyInteresting}
                          </div>
                        )}

                        {searchMeta && (
                          <div className="search-meta-bar">
                            <span className="score-pill">
                              score {searchMeta.score.toFixed(3)}
                            </span>
                            {searchMeta.matchedChannels.map((ch) => (
                              <span key={ch} className="channel-pill">
                                {ch}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="item-card-foot">
                          <div className="tag-strip">
                            {item.tags.slice(0, 4).map((t) => (
                              <span key={t} className="tag-pill">
                                #{t}
                              </span>
                            ))}
                          </div>
                          <div className="item-stats">
                            {relCount > 0 && (
                              <span className="stat-item" title="연결된 관계">
                                <Link2 size={11} /> {relCount}
                              </span>
                            )}
                            {typeof item.metadata.stars === "number" ? (
                              <span className="stat-item">
                                ★ {item.metadata.stars.toLocaleString()}
                              </span>
                            ) : item.kind === "paper" ? (
                              <span className="stat-item">
                                {[
                                  item.metadata.year,
                                  item.metadata.fileId ? "PDF" : null,
                                  typeof item.metadata.citationCount === "number"
                                    ? `cite ${item.metadata.citationCount}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || item.metadata.siteName || ""}
                              </span>
                            ) : (
                              item.metadata.siteName && (
                                <span className="stat-item">
                                  {item.metadata.siteName}
                                </span>
                              )
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </section>
              ) : (
                <section className="list-table" aria-live="polite">
                  {displayedCards.map(({ item, searchMeta }) => {
                    const relCount = relationCountMap.get(item.id) ?? 0;
                    return (
                      <div key={item.id} className="list-row">
                        <span className={`kind-chip kind-${item.kind}`}>
                          <KindIcon kind={item.kind} size={11} />
                          {KIND_META[item.kind].short}
                        </span>
                        <button
                          type="button"
                          className="list-row-title"
                          onClick={() => setSelectedItemId(item.id)}
                        >
                          {item.title}
                        </button>
                        <span className="list-row-desc">
                          {item.whyInteresting ||
                            item.summary ||
                            item.description}
                        </span>
                        {(item.inputs.length > 0 ||
                          item.outputs.length > 0) && (
                          <span className="io-preview-pill">
                            {item.inputs[0] ?? "*"} <ArrowRight size={10} />{" "}
                            {item.outputs[0] ?? "*"}
                          </span>
                        )}
                        {searchMeta && (
                          <span className="score-pill">
                            {searchMeta.score.toFixed(3)}
                          </span>
                        )}
                        {relCount > 0 && (
                          <span className="stat-item">
                            <Link2 size={11} /> {relCount}
                          </span>
                        )}
                        <span className={`status-chip status-${item.status}`}>
                          {item.status}
                        </span>
                      </div>
                    );
                  })}
                </section>
              )}
            </div>
          )}

          {view === "graph" && (
            <GraphView
              graph={graph}
              theme={theme}
              onSelectItem={(item) => setSelectedItemId(item.id)}
              onOpenCapture={() => openQuickCapture()}
            />
          )}

          {view === "pipeline" && (
            <PipelineView
              onSelectItem={(id) => setSelectedItemId(id)}
              onRelationCreated={() => void refreshData(true)}
              onNotify={notify}
            />
          )}

          {view === "settings" && (
            <SettingsView
              onSettingsUpdated={() => void refreshData(true)}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {captureOpen && (
        <QuickCaptureModal
          initialUrl={capturePresetUrl}
          initialWhy={capturePresetWhy}
          onClose={() => setCaptureOpen(false)}
          onSaved={(savedTitle, queued) => {
            notify(
              "success",
              queued
                ? "저장 완료 · 백그라운드 AI 정리 시작"
                : "Weft Inbox에 저장했습니다",
              savedTitle,
            );
            void refreshData(true);
            if (queued) {
              setTimeout(() => void refreshData(true), 5500);
            }
          }}
          onError={(msg) => notify("error", "저장 실패", msg)}
        />
      )}

      {selectedItemId && (
        <ItemDetailDrawer
          itemId={selectedItemId}
          allItems={allItems}
          onClose={() => setSelectedItemId(null)}
          onChanged={() => void refreshData(true)}
          onNotify={notify}
        />
      )}

      {showTopBtn && (
        <button
          type="button"
          className="btn btn-secondary back-to-top"
          onClick={() =>
            mainRef.current?.scrollTo({ top: 0, behavior: "smooth" })
          }
          aria-label="맨 위로 이동"
        >
          <ArrowUp size={14} /> Top
        </button>
      )}

      <ToastStack
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((prev) => prev.filter((t) => t.id !== id))
        }
      />
    </div>
  );
}
