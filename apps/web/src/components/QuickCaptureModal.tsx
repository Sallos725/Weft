import { Link2, Loader2, Sparkles, StickyNote, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type { ItemKind } from "../types";
import { KIND_META, KindIcon } from "./KindBadge";

function detectKindPreview(raw: string): ItemKind | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(s) || s.includes("github.com/")) {
    return "github_repo";
  }
  if (s.includes("arxiv.org/")) return "paper";
  if (s.includes("youtube.com/") || s.includes("youtu.be/")) return "video";
  if (s.startsWith("http://") || s.startsWith("https://") || s.includes(".")) {
    return "article";
  }
  return null;
}

interface QuickCaptureModalProps {
  initialUrl?: string;
  initialMode?: "url" | "note";
  onClose: () => void;
  onSaved: (title: string) => void;
  onError: (msg: string) => void;
}

export function QuickCaptureModal({
  initialUrl = "",
  initialMode = "url",
  onClose,
  onSaved,
  onError,
}: QuickCaptureModalProps) {
  const [mode, setMode] = useState<"url" | "note">(initialMode);
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState("");
  const [why, setWhy] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [mode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const detectedKind = useMemo(() => detectKindPreview(url), [url]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === "url" && !url.trim()) return;
    if (mode === "note" && !title.trim() && !why.trim()) return;

    const tags = tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setSubmitting(true);
    try {
      const { item } =
        mode === "url"
          ? await api.addInbox({
              url: url.trim(),
              whyInteresting: why.trim(),
              tags,
            })
          : await api.addInbox({
              kind: "note",
              title: title.trim() || "Quick Note",
              whyInteresting: why.trim(),
              notes: why.trim(),
              tags,
            });
      onSaved(item.title);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : "저장에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog-card capture-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="새 아이템 캡처"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-header">
          <div className="segmented-control">
            <button
              type="button"
              className={`seg-btn ${mode === "url" ? "active" : ""}`}
              onClick={() => setMode("url")}
            >
              <Link2 size={14} /> URL 캡처
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "note" ? "active" : ""}`}
              onClick={() => setMode("note")}
            >
              <StickyNote size={14} /> 자유 메모
            </button>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="닫기"
          >
            <X size={16} />
          </button>
        </div>

        <form className="capture-form" onSubmit={handleSubmit}>
          {mode === "url" ? (
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="capture-url">URL 또는 GitHub slug</label>
                {detectedKind && (
                  <span className={`kind-chip kind-${detectedKind}`}>
                    <KindIcon kind={detectedKind} size={11} />
                    자동 감지: {KIND_META[detectedKind].label}
                  </span>
                )}
              </div>
              <input
                ref={inputRef}
                id="capture-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://github.com/shitagaki-lab/see-through, arxiv.org/abs/..., 블로그/유튜브 URL"
                required
              />
              <div className="example-row">
                <span className="muted-xs">빠른 예시:</span>
                <button
                  type="button"
                  className="ghost-link-btn"
                  onClick={() => setUrl("shitagaki-lab/see-through")}
                >
                  shitagaki-lab/see-through
                </button>
                <button
                  type="button"
                  className="ghost-link-btn"
                  onClick={() => setUrl("tsunehimatoi/psd2live")}
                >
                  tsunehimatoi/psd2live
                </button>
              </div>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="capture-title">메모 제목</label>
              <input
                ref={inputRef}
                id="capture-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="예: 단일 일러스트 → Live2D 자동화 파이프라인 구상"
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="capture-why">
              {mode === "url" ? "왜 재밌었나요? (한 줄 맥락 메모)" : "메모 내용"}
            </label>
            <textarea
              id="capture-why"
              rows={3}
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              placeholder={
                mode === "url"
                  ? "예: psd2live 앞단에 붙이면 일러스트 한 장으로 Live2D까지 자동화 가능할 듯"
                  : "아이디어, 트러블슈팅, 프롬프트 메모를 적어두면 검색과 관계 그래프에 자동 연결됩니다."
              }
            />
          </div>

          <div className="field">
            <label htmlFor="capture-tags">태그 (선택, 쉼표 구분)</label>
            <input
              id="capture-tags"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="live2d, anime, pipeline"
            />
          </div>

          <div className="capture-footer">
            <span className="muted-xs">
              <Sparkles size={12} /> Inbox로 저장되며 원문을 자동 추출해
              인덱싱합니다.
            </span>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onClose}
              >
                취소
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting && <Loader2 size={14} className="spin" />}
                {submitting ? "수집 & 저장 중..." : "아카이브에 저장"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
