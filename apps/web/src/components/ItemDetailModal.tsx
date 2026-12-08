import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Link2,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import type {
  ItemDetail,
  ItemKind,
  ItemStatus,
  ItemSummary,
  RelationType,
} from "../types";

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

interface ItemDetailModalProps {
  itemId: string;
  allItems: ItemSummary[];
  onClose: () => void;
  onChanged: () => void;
}

export function ItemDetailModal({
  itemId,
  allItems,
  onClose,
  onChanged,
}: ItemDetailModalProps) {
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSnapshot, setShowSnapshot] = useState(false);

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

  const loadDetail = async () => {
    setLoading(true);
    setError(null);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load item");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [itemId]);

  const splitCsv = (raw: string) =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSave = async (refreshSource = false) => {
    if (!detail) return;
    setSaving(true);
    setError(null);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save changes");
    } finally {
      setSaving(false);
    }
  };

  const handleAddRelation = async () => {
    if (!detail || !relTarget) return;
    setSaving(true);
    setError(null);
    try {
      await api.createRelation({
        source: detail.id,
        target: relTarget,
        relationType: relType,
        reason: relReason,
      });
      setRelTarget("");
      setRelReason("");
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add relation");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRelation = async (relationId: string) => {
    setSaving(true);
    try {
      await api.deleteRelation(relationId);
      await loadDetail();
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!detail) return;
    if (!window.confirm(`"${detail.title}" 을(를) 삭제하시겠습니까?`)) return;
    setSaving(true);
    try {
      await api.deleteItem(detail.id);
      onChanged();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>{detail?.title ?? "Loading..."}</h2>
            {detail && (
              <div className="meta-row">
                <span className={`chip-static kind-${detail.kind}`}>
                  {detail.kind}
                </span>
                {detail.url && (
                  <a
                    href={detail.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-link"
                  >
                    원본 열기 <ExternalLink size={13} />
                  </a>
                )}
                {typeof detail.metadata.stars === "number" && (
                  <span className="chip-static">
                    ★ {detail.metadata.stars.toLocaleString()}
                  </span>
                )}
                {detail.metadata.language && (
                  <span className="chip-static">{detail.metadata.language}</span>
                )}
                {detail.metadata.siteName && (
                  <span className="chip-static">{detail.metadata.siteName}</span>
                )}
                {detail.metadata.extractedVia && (
                  <span className="chip-static">
                    via:{detail.metadata.extractedVia}
                  </span>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            aria-label="Close detail"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {loading && <p className="muted">불러오는 중...</p>}
          {error && <div className="alert-error">{error}</div>}

          {detail && (
            <>
              <div className="form-grid">
                <label className="field">
                  <span>제목 (Title)</span>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>종류 (Kind)</span>
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value as ItemKind)}
                  >
                    {KIND_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>상태 (Status)</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ItemStatus)}
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>태그 (쉼표 구분)</span>
                  <input
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="live2d, anime, paper"
                  />
                </label>

                <label className="field">
                  <span>Inputs (쉼표 구분)</span>
                  <input
                    value={inputsText}
                    onChange={(e) => setInputsText(e.target.value)}
                    placeholder="single-anime-image"
                  />
                </label>

                <label className="field">
                  <span>Outputs (쉼표 구분)</span>
                  <input
                    value={outputsText}
                    onChange={(e) => setOutputsText(e.target.value)}
                    placeholder="layered-psd"
                  />
                </label>
              </div>

              <label className="field">
                <span>요약 (Summary)</span>
                <textarea
                  rows={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                />
              </label>

              <label className="field">
                <span>왜 재밌었는가 (Why Interesting)</span>
                <textarea
                  rows={2}
                  value={whyInteresting}
                  onChange={(e) => setWhyInteresting(e.target.value)}
                />
              </label>

              <label className="field">
                <span>연동/활용 아이디어 (Integration Ideas)</span>
                <textarea
                  rows={2}
                  value={integrationIdeas}
                  onChange={(e) => setIntegrationIdeas(e.target.value)}
                />
              </label>

              <label className="field">
                <span>추가 메모 (Notes)</span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              {detail.metadata.highlights &&
                detail.metadata.highlights.length > 0 && (
                  <div className="highlights-box">
                    <span className="muted">저장된 하이라이트</span>
                    {detail.metadata.highlights.map((hl, i) => (
                      <blockquote key={i}>{hl}</blockquote>
                    ))}
                  </div>
                )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() => void handleSave(false)}
                >
                  저장 & 재인덱싱
                </button>
                {detail.url && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={saving}
                    onClick={() => void handleSave(true)}
                  >
                    <RefreshCw size={14} /> 원본 재수집
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={saving}
                  onClick={() => void handleDeleteItem()}
                >
                  <Trash2 size={14} /> 삭제
                </button>
              </div>

              {detail.contentSnapshot && (
                <div className="snapshot-section">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowSnapshot((v) => !v)}
                  >
                    {showSnapshot ? (
                      <ChevronDown size={14} />
                    ) : (
                      <ChevronRight size={14} />
                    )}
                    아카이브 본문 스냅샷 ({detail.contentSnapshot.length.toLocaleString()}
                    자)
                  </button>
                  {showSnapshot && (
                    <pre className="snapshot-pre">{detail.contentSnapshot}</pre>
                  )}
                </div>
              )}

              <section className="relations-section">
                <h3>
                  <Link2 size={16} /> 연결된 아이템 (
                  {detail.outgoingRelations.length +
                    detail.incomingRelations.length}
                  )
                </h3>

                <div className="relation-list">
                  {[...detail.outgoingRelations, ...detail.incomingRelations].map(
                    (rel) => (
                      <div key={rel.id} className="relation-row">
                        <span>
                          <strong>{rel.sourceTitle}</strong>{" "}
                          <span className="chip-static">{rel.relationType}</span>{" "}
                          → <strong>{rel.targetTitle}</strong>
                          {rel.reason && (
                            <em className="muted"> — {rel.reason}</em>
                          )}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleDeleteRelation(rel.id)}
                        >
                          해제
                        </button>
                      </div>
                    ),
                  )}
                  {detail.outgoingRelations.length === 0 &&
                    detail.incomingRelations.length === 0 && (
                      <p className="muted">아직 연결된 관계가 없습니다.</p>
                    )}
                </div>

                <div className="add-relation-form">
                  <select
                    value={relType}
                    onChange={(e) => setRelType(e.target.value as RelationType)}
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
                          [{r.kind}] {r.title}
                        </option>
                      ))}
                  </select>
                  <input
                    value={relReason}
                    onChange={(e) => setRelReason(e.target.value)}
                    placeholder="연결 이유 (예: 이 논문을 구현한 레포)"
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
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
