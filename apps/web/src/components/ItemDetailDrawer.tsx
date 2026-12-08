import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type {
  ItemDetail,
  ItemKind,
  ItemStatus,
  ItemSummary,
  RelationType,
} from "../types";
import { KIND_META, KindIcon } from "./KindBadge";

const KIND_OPTIONS: ItemKind[] = [
  "github_repo",
  "paper",
  "article",
  "video",
  "bookmark",
  "note",
];

const STATUS_OPTIONS: ItemStatus[] = [
  "inbox",
  "watching",
  "tried",
  "integrated",
  "archived",
];

const RELATION_OPTIONS: RelationType[] = [
  "feeds_into",
  "implements",
  "explains",
  "reviews",
  "similar_to",
  "alternative_to",
  "extends",
  "wraps",
  "uses",
  "cites",
  "related_to",
];

interface ItemDetailDrawerProps {
  itemId: string;
  allItems: ItemSummary[];
  onClose: () => void;
  onChanged: () => void;
  onNotify: (
    tone: "success" | "error" | "info",
    title: string,
    description?: string,
  ) => void;
}

export function ItemDetailDrawer({
  itemId,
  allItems,
  onClose,
  onChanged,
  onNotify,
}: ItemDetailDrawerProps) {
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [drawerTab, setDrawerTab] = useState<"edit" | "relations">("edit");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enriching, setEnriching] = useState(false);

  const [kind, setKind] = useState<ItemKind>("bookmark");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<ItemStatus>("watching");
  const [summary, setSummary] = useState("");
  const [whyInteresting, setWhyInteresting] = useState("");
  const [integrationIdeas, setIntegrationIdeas] = useState("");
  const [notes, setNotes] = useState("");
  const [inputsText, setInputsText] = useState("");
  const [outputsText, setOutputsText] = useState("");
  const [tagsText, setTagsText] = useState("");

  const [relTarget, setRelTarget] = useState("");
  const [relType, setRelType] = useState<RelationType>("feeds_into");
  const [relReason, setRelReason] = useState("");
  const [copiedBib, setCopiedBib] = useState(false);

  const bodyRef = useRef<HTMLDivElement>(null);

  const loadDetail = async (preserveScroll = false) => {
    const prevScroll = preserveScroll ? bodyRef.current?.scrollTop ?? 0 : 0;
    setLoading(true);
    try {
      const { item } = await api.getItem(itemId);
      setDetail(item);
      setKind(item.kind);
      setTitle(item.title);
      setStatus(item.status);
      setSummary(item.summary);
      setWhyInteresting(item.whyInteresting);
      setIntegrationIdeas(item.integrationIdeas);
      setNotes(item.notes);
      setInputsText(item.inputs.join(", "));
      setOutputsText(item.outputs.join(", "));
      setTagsText(item.tags.join(", "));
      if (preserveScroll) {
        requestAnimationFrame(() => {
          if (bodyRef.current) bodyRef.current.scrollTop = prevScroll;
        });
      }
    } catch (err) {
      onNotify(
        "error",
        "상세 정보를 불러오지 못했습니다",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail(false);
  }, [itemId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const splitCsv = (raw: string) =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSave = async (refreshSource = false) => {
    if (!detail) return;
    const prevScroll = bodyRef.current?.scrollTop ?? 0;
    setSaving(true);
    try {
      const { item } = await api.updateItem(detail.id, {
        kind,
        title,
        status,
        summary,
        whyInteresting,
        integrationIdeas,
        notes,
        inputs: splitCsv(inputsText),
        outputs: splitCsv(outputsText),
        tags: splitCsv(tagsText),
        refreshSource,
      });
      setDetail(item);
      onChanged();
      onNotify(
        "success",
        refreshSource ? "원본 재수집 및 저장 완료" : "저장 & 재인덱싱 완료",
        item.title,
      );
      requestAnimationFrame(() => {
        if (bodyRef.current) bodyRef.current.scrollTop = prevScroll;
      });
    } catch (err) {
      onNotify(
        "error",
        "저장 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleEnrich = async () => {
    if (!detail) return;
    setEnriching(true);
    try {
      const res = await api.enrichItem(detail.id);
      setDetail(res.item);
      setStatus(res.item.status);
      setSummary(res.item.summary);
      setIntegrationIdeas(res.item.integrationIdeas);
      setInputsText(res.item.inputs.join(", "));
      setOutputsText(res.item.outputs.join(", "));
      setTagsText(res.item.tags.join(", "));
      onChanged();
      onNotify(
        "success",
        "AI 자동 정리 완료",
        `${res.provider} (${res.model})${res.linkedRelations > 0 ? ` · 관계 ${res.linkedRelations}건 연결` : ""}`,
      );
    } catch (err) {
      onNotify(
        "error",
        "AI 정리 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setEnriching(false);
    }
  };

  const handleAddRelation = async () => {
    if (!detail || !relTarget) return;
    setSaving(true);
    try {
      await api.createRelation({
        source: detail.id,
        target: relTarget,
        relationType: relType,
        reason: relReason,
      });
      setRelTarget("");
      setRelReason("");
      await loadDetail(true);
      onChanged();
      onNotify("success", "관계가 연결되었습니다");
    } catch (err) {
      onNotify(
        "error",
        "관계 연결 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRelation = async (relationId: string) => {
    setSaving(true);
    try {
      await api.deleteRelation(relationId);
      await loadDetail(true);
      onChanged();
      onNotify("info", "관계를 해제했습니다");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!detail) return;
    if (!window.confirm(`"${detail.title}" 을(를) 아카이브에서 삭제할까요?`)) {
      return;
    }
    setSaving(true);
    try {
      await api.deleteItem(detail.id);
      onChanged();
      onNotify("info", "아이템을 삭제했습니다", detail.title);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleCopyBibtex = async () => {
    if (!detail) return;
    try {
      const { bibtex } = await api.getItemBibtex(detail.id);
      await navigator.clipboard.writeText(bibtex);
      setCopiedBib(true);
      onNotify("success", "BibTeX 인용을 클립보드에 복사했습니다");
      setTimeout(() => setCopiedBib(false), 1800);
    } catch (err) {
      onNotify(
        "error",
        "BibTeX 복사 실패",
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handleOpenPdf = async () => {
    if (!detail) return;
    if (detail.metadata.fileId) {
      try {
        await api.openPdfFile(detail.metadata.fileId);
      } catch (err) {
        onNotify(
          "error",
          "PDF 열기 실패",
          err instanceof Error ? err.message : undefined,
        );
      }
      return;
    }
    if (detail.metadata.pdfUrl) {
      window.open(detail.metadata.pdfUrl, "_blank", "noopener,noreferrer");
    }
  };

  const totalRelations = detail
    ? detail.outgoingRelations.length + detail.incomingRelations.length
    : 0;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label="아이템 상세"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header">
          <div className="drawer-title-wrap">
            {detail && (
              <div className="drawer-meta-top">
                <span className={`kind-chip kind-${detail.kind}`}>
                  <KindIcon kind={detail.kind} size={11} />
                  {KIND_META[detail.kind].label}
                </span>
                <span className={`status-chip status-${detail.status}`}>
                  {detail.status}
                </span>
                {typeof detail.metadata.stars === "number" && (
                  <span className="meta-pill">
                    ★ {detail.metadata.stars.toLocaleString()}
                  </span>
                )}
                {detail.metadata.language && (
                  <span className="meta-pill">{detail.metadata.language}</span>
                )}
                {detail.metadata.extractedVia && (
                  <span className="meta-pill">
                    via:{detail.metadata.extractedVia}
                  </span>
                )}
              </div>
            )}
            <h2>{detail?.title ?? "불러오는 중..."}</h2>
            {detail?.url && (
              <a
                href={detail.url}
                target="_blank"
                rel="noreferrer"
                className="drawer-url-link"
              >
                {detail.url} <ExternalLink size={12} />
              </a>
            )}
            {detail &&
              (detail.kind === "paper" ||
                detail.metadata.fileId ||
                detail.metadata.pdfUrl ||
                detail.kind === "github_repo") && (
                <div className="drawer-quick-actions">
                  {(detail.metadata.fileId || detail.metadata.pdfUrl) && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => void handleOpenPdf()}
                    >
                      <BookOpen size={12} />
                      {detail.metadata.fileId
                        ? `로컬 PDF 열기${detail.metadata.pageCount ? ` (${detail.metadata.pageCount}p)` : ""}`
                        : "원문 PDF 열기"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => void handleCopyBibtex()}
                  >
                    {copiedBib ? <Check size={12} /> : <Copy size={12} />}
                    {copiedBib ? "BibTeX 복사됨" : "BibTeX 복사"}
                  </button>
                </div>
              )}
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-tabs">
          <button
            type="button"
            className={`drawer-tab ${drawerTab === "edit" ? "active" : ""}`}
            onClick={() => {
              setDrawerTab("edit");
              if (bodyRef.current) bodyRef.current.scrollTop = 0;
            }}
          >
            <SlidersHorizontal size={14} /> 개요 & 맥락 편집
          </button>
          <button
            type="button"
            className={`drawer-tab ${drawerTab === "relations" ? "active" : ""}`}
            onClick={() => {
              setDrawerTab("relations");
              if (bodyRef.current) bodyRef.current.scrollTop = 0;
            }}
          >
            <Link2 size={14} /> 관계 ({totalRelations}) & 스냅샷
          </button>
        </div>

        <div className="drawer-body" ref={bodyRef}>
          {loading && !detail && (
            <div className="settings-loading">
              <Loader2 size={18} className="spin" /> 불러오는 중...
            </div>
          )}

          {detail && drawerTab === "edit" && (
            <div className="drawer-form">
              {detail.kind === "paper" &&
                (detail.metadata.authors?.length ||
                  detail.metadata.venue ||
                  detail.metadata.doi ||
                  detail.metadata.year ||
                  detail.metadata.citationCount !== undefined) && (
                  <div className="paper-meta-banner">
                    {detail.metadata.authors &&
                      detail.metadata.authors.length > 0 && (
                        <div className="paper-meta-authors">
                          {detail.metadata.authors.slice(0, 6).join(", ")}
                          {detail.metadata.authors.length > 6
                            ? ` 외 ${detail.metadata.authors.length - 6}명`
                            : ""}
                        </div>
                      )}
                    <div className="paper-meta-pills">
                      {detail.metadata.venue && (
                        <span className="meta-pill">{detail.metadata.venue}</span>
                      )}
                      {detail.metadata.year && (
                        <span className="meta-pill">{detail.metadata.year}</span>
                      )}
                      {typeof detail.metadata.citationCount === "number" && (
                        <span className="meta-pill">
                          Cited by {detail.metadata.citationCount.toLocaleString()}
                        </span>
                      )}
                      {detail.metadata.doi && (
                        <span className="meta-pill">
                          DOI: {detail.metadata.doi}
                        </span>
                      )}
                      {detail.metadata.arxivId && (
                        <span className="meta-pill">
                          arXiv:{detail.metadata.arxivId}
                        </span>
                      )}
                    </div>
                  </div>
                )}

              <div className="two-col-fields">
                <div className="field">
                  <label htmlFor="edit-title">제목</label>
                  <input
                    id="edit-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="edit-kind">종류</label>
                  <select
                    id="edit-kind"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as ItemKind)}
                  >
                    {KIND_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {KIND_META[opt].label} ({opt})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="edit-status">상태</label>
                  <select
                    id="edit-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ItemStatus)}
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="edit-tags">태그 (쉼표 구분)</label>
                  <input
                    id="edit-tags"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="ai, paper, pipeline"
                  />
                </div>
              </div>

              <div className="io-editor-box">
                <div className="io-editor-title">
                  <span>I/O 파이프라인 시그니처</span>
                  {(inputsText.trim() || outputsText.trim()) && (
                    <span className="io-preview-pill">
                      {inputsText.trim() || "any"} <ArrowRight size={11} />{" "}
                      {outputsText.trim() || "any"}
                    </span>
                  )}
                </div>
                <div className="two-col-fields">
                  <div className="field">
                    <label htmlFor="edit-inputs">Inputs</label>
                    <input
                      id="edit-inputs"
                      className="mono-input"
                      value={inputsText}
                      onChange={(e) => setInputsText(e.target.value)}
                      placeholder="input-format (예: markdown, pdf, image)"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-outputs">Outputs</label>
                    <input
                      id="edit-outputs"
                      className="mono-input"
                      value={outputsText}
                      onChange={(e) => setOutputsText(e.target.value)}
                      placeholder="output-format (예: json, embeddings, psd)"
                    />
                  </div>
                </div>
              </div>

              <div className="field">
                <label htmlFor="edit-summary">요약 (Summary)</label>
                <textarea
                  id="edit-summary"
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="핵심 기능과 해결하는 문제를 정리합니다."
                />
              </div>

              <div className="field">
                <label htmlFor="edit-why">왜 재밌었는가 (Why Interesting)</label>
                <textarea
                  id="edit-why"
                  rows={2}
                  value={whyInteresting}
                  onChange={(e) => setWhyInteresting(e.target.value)}
                  placeholder="저장한 결정적 이유나 인상 깊었던 포인트"
                />
              </div>

              <div className="field">
                <label htmlFor="edit-ideas">
                  연동 / 활용 아이디어 (Integration Ideas)
                </label>
                <textarea
                  id="edit-ideas"
                  rows={2}
                  value={integrationIdeas}
                  onChange={(e) => setIntegrationIdeas(e.target.value)}
                  placeholder="다른 레포나 내 워크플로우와 어떻게 연결할지"
                />
              </div>

              <div className="field">
                <label htmlFor="edit-notes">자유 메모 (Notes)</label>
                <textarea
                  id="edit-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
          )}

          {detail && drawerTab === "relations" && (
            <div className="drawer-form">
              <section className="sub-card">
                <div className="sub-card-title">
                  <Link2 size={15} /> 연결된 관계 ({totalRelations})
                </div>

                <div className="relation-list">
                  {[
                    ...detail.outgoingRelations,
                    ...detail.incomingRelations,
                  ].map((rel) => (
                    <div key={rel.id} className="relation-row">
                      <div className="relation-row-main">
                        <span className="rel-node-name">{rel.sourceTitle}</span>
                        <span className="rel-type-pill">{rel.relationType}</span>
                        <ArrowRight size={12} className="muted" />
                        <span className="rel-node-name">{rel.targetTitle}</span>
                        {rel.reason && (
                          <div className="rel-reason">{rel.reason}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => void handleDeleteRelation(rel.id)}
                      >
                        해제
                      </button>
                    </div>
                  ))}
                  {totalRelations === 0 && (
                    <p className="muted-sm">
                      아직 연결된 관계가 없습니다. 아래에서 직접 연결하거나 MCP
                      대화에서 AI에게 연결을 맡길 수 있습니다.
                    </p>
                  )}
                </div>

                <div className="add-relation-stack">
                  <div className="two-col-fields">
                    <select
                      value={relType}
                      onChange={(e) =>
                        setRelType(e.target.value as RelationType)
                      }
                    >
                      {RELATION_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <select
                      value={relTarget}
                      onChange={(e) => setRelTarget(e.target.value)}
                    >
                      <option value="">대상 아이템 선택...</option>
                      {allItems
                        .filter((r) => r.id !== detail.id)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            [{KIND_META[r.kind].short}] {r.title}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="secret-input-row">
                    <input
                      value={relReason}
                      onChange={(e) => setRelReason(e.target.value)}
                      placeholder="연결 이유 (예: 출력 포맷을 다음 도구 입력으로 전달)"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!relTarget || saving}
                      onClick={() => void handleAddRelation()}
                    >
                      연결 추가
                    </button>
                  </div>
                </div>
              </section>

              {detail.metadata.highlights &&
                detail.metadata.highlights.length > 0 && (
                  <section className="sub-card">
                    <div className="sub-card-title">저장된 하이라이트</div>
                    <div className="highlights-stack">
                      {detail.metadata.highlights.map((hl, i) => (
                        <blockquote key={i}>{hl}</blockquote>
                      ))}
                    </div>
                  </section>
                )}

              <section className="sub-card">
                <div className="sub-card-title">
                  <FileText size={15} /> 아카이브 본문 스냅샷 (
                  {detail.contentSnapshot.length.toLocaleString()}자)
                </div>
                {detail.contentSnapshot ? (
                  <pre className="snapshot-pre">{detail.contentSnapshot}</pre>
                ) : (
                  <p className="muted-sm">저장된 스냅샷 텍스트가 없습니다.</p>
                )}
              </section>
            </div>
          )}
        </div>

        {detail && (
          <div className="drawer-footer">
            <button
              type="button"
              className="btn btn-danger-ghost"
              disabled={saving}
              onClick={() => void handleDeleteItem()}
            >
              <Trash2 size={14} /> 삭제
            </button>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving || enriching}
                onClick={() => void handleEnrich()}
              >
                {enriching ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Sparkles size={14} />
                )}
                {enriching ? "AI 분석 중..." : "AI 자동 정리"}
              </button>
              {detail.url && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving || enriching}
                  onClick={() => void handleSave(true)}
                >
                  <RefreshCw size={14} /> 원본 재수집
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving || enriching}
                onClick={() => void handleSave(false)}
              >
                {saving ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Save size={14} />
                )}
                저장 & 재인덱싱
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
