import {
  BookMarked,
  FileUp,
  Link2,
  Loader2,
  Sparkles,
  StickyNote,
  Upload,
  X,
} from "lucide-react";
import {
  type DragEvent,
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "../api";
import type { ItemKind } from "../types";
import { KIND_META, KindIcon } from "./KindBadge";

type CaptureMode = "url" | "pdf" | "bibtex" | "note";

function detectKindPreview(raw: string): ItemKind | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (
    /^(?:doi:\s*)?10\.\d{4,9}\//.test(s) ||
    s.includes("doi.org/") ||
    s.includes("arxiv.org/") ||
    s.startsWith("arxiv:") ||
    s.includes("huggingface.co/papers/") ||
    s.includes("openreview.net/") ||
    s.includes("semanticscholar.org/paper/") ||
    s.includes("dl.acm.org/doi/")
  ) {
    return "paper";
  }
  if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(s) || s.includes("github.com/")) {
    return "github_repo";
  }
  if (s.includes("youtube.com/") || s.includes("youtu.be/")) return "video";
  if (s.startsWith("http://") || s.startsWith("https://") || s.includes(".")) {
    return "article";
  }
  return null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface QuickCaptureModalProps {
  initialUrl?: string;
  initialWhy?: string;
  initialMode?: CaptureMode;
  onClose: () => void;
  onSaved: (message: string, backgroundEnrichQueued?: boolean) => void;
  onError: (msg: string) => void;
}

export function QuickCaptureModal({
  initialUrl = "",
  initialWhy = "",
  initialMode = "url",
  onClose,
  onSaved,
  onError,
}: QuickCaptureModalProps) {
  const [mode, setMode] = useState<CaptureMode>(initialMode);
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState("");
  const [why, setWhy] = useState(initialWhy);
  const [tagsText, setTagsText] = useState("");
  const [bibtex, setBibtex] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const bibFileRef = useRef<HTMLInputElement>(null);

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

  const bibtexEntryCount = useMemo(() => {
    const matches = bibtex.match(/@[a-zA-Z]+\s*[{(]/g);
    return matches ? matches.length : 0;
  }, [bibtex]);

  const handleDropPdf = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped && dropped.name.toLowerCase().endsWith(".pdf")) {
      setPdfFile(dropped);
    } else if (dropped) {
      onError("PDF(.pdf) 파일만 업로드할 수 있습니다.");
    }
  };

  const handleBibFileSelect = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setBibtex(text);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const tags = tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    if (mode === "url" && !url.trim()) return;
    if (mode === "note" && !title.trim() && !why.trim()) return;
    if (mode === "pdf" && !pdfFile) return;
    if (mode === "bibtex" && !bibtex.trim()) return;

    setSubmitting(true);
    try {
      if (mode === "url") {
        const res = await api.addInbox({
          url: url.trim(),
          whyInteresting: why.trim(),
          tags,
        });
        onSaved(res.item.title, res.backgroundEnrichQueued);
      } else if (mode === "note") {
        const res = await api.addInbox({
          kind: "note",
          title: title.trim() || "Quick Note",
          whyInteresting: why.trim(),
          notes: why.trim(),
          tags,
        });
        onSaved(res.item.title, res.backgroundEnrichQueued);
      } else if (mode === "pdf" && pdfFile) {
        const res = await api.uploadPdf({
          file: pdfFile,
          title: title.trim() || undefined,
          whyInteresting: why.trim(),
          tags: tagsText,
        });
        onSaved(
          `${res.item.title} (PDF 아카이브 완료)`,
          res.backgroundEnrichQueued,
        );
      } else if (mode === "bibtex") {
        const res = await api.importBibtex({
          bibtex: bibtex.trim(),
          whyInteresting: why.trim(),
          tags,
        });
        onSaved(
          `BibTeX ${res.imported.length}/${res.parsed}건 임포트 완료`,
          res.backgroundEnrichQueued,
        );
      }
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
              <Link2 size={13} /> URL / DOI
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "pdf" ? "active" : ""}`}
              onClick={() => setMode("pdf")}
            >
              <FileUp size={13} /> PDF
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "bibtex" ? "active" : ""}`}
              onClick={() => setMode("bibtex")}
            >
              <BookMarked size={13} /> BibTeX
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "note" ? "active" : ""}`}
              onClick={() => setMode("note")}
            >
              <StickyNote size={13} /> 메모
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
          {mode === "url" && (
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="capture-url">
                  URL, GitHub slug, 또는 학술 DOI
                </label>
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
                placeholder="GitHub, DOI (10.xxxx/...), arXiv, OpenReview, HF Papers, YouTube, 웹 링크"
                required
              />
            </div>
          )}

          {mode === "pdf" && (
            <>
              <div
                className={`pdf-dropzone ${dragging ? "dragging" : ""} ${pdfFile ? "has-file" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDropPdf}
                onClick={() => pdfInputRef.current?.click()}
              >
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  hidden
                  onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                />
                <Upload size={22} className="muted" />
                {pdfFile ? (
                  <div className="pdf-picked">
                    <strong>{pdfFile.name}</strong>
                    <span className="muted-xs">
                      {formatBytes(pdfFile.size)} · 클릭하여 다른 파일 선택
                    </span>
                  </div>
                ) : (
                  <div className="pdf-picked">
                    <strong>논문 PDF를 여기로 드래그하거나 클릭</strong>
                    <span className="muted-xs">
                      최대 50MB · 본문 텍스트 자동 추출 + 내부 DOI/arXiv 감지 시
                      학술 메타 보강
                    </span>
                  </div>
                )}
              </div>

              <div className="field">
                <label htmlFor="pdf-title">제목 (비워두면 PDF에서 자동 추출)</label>
                <input
                  id="pdf-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="자동 추출된 제목 대신 직접 지정할 때만 입력"
                />
              </div>
            </>
          )}

          {mode === "bibtex" && (
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="capture-bibtex">
                  BibTeX 붙여넣기 또는 .bib 파일 불러오기
                </label>
                <div className="btn-group">
                  {bibtexEntryCount > 0 && (
                    <span className="kind-chip kind-paper">
                      {bibtexEntryCount}건 감지됨
                    </span>
                  )}
                  <button
                    type="button"
                    className="ghost-link-btn"
                    onClick={() => bibFileRef.current?.click()}
                  >
                    .bib 파일 열기
                  </button>
                  <input
                    ref={bibFileRef}
                    type="file"
                    accept=".bib,text/plain"
                    hidden
                    onChange={(e) =>
                      void handleBibFileSelect(e.target.files?.[0])
                    }
                  />
                </div>
              </div>
              <textarea
                id="capture-bibtex"
                className="mono-input"
                rows={6}
                value={bibtex}
                onChange={(e) => setBibtex(e.target.value)}
                placeholder={`@inproceedings{key2026,\n  title = {Paper Title},\n  author = {First Author and Second Author},\n  booktitle = {SIGGRAPH / CVPR / NeurIPS},\n  year = {2026},\n  doi = {10.xxxx/...}\n}`}
                required
              />
            </div>
          )}

          {mode === "note" && (
            <div className="field">
              <label htmlFor="capture-title">메모 제목</label>
              <input
                ref={inputRef}
                id="capture-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="메모 제목"
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="capture-why">
              {mode === "note"
                ? "메모 내용"
                : "왜 재밌었나요? (한 줄 맥락 메모, 선택)"}
            </label>
            <textarea
              id="capture-why"
              rows={mode === "note" ? 4 : 2}
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              placeholder={
                mode === "note"
                  ? "아이디어, 트러블슈팅, 프롬프트 메모를 적어두면 검색과 관계 그래프에 자동 연결됩니다."
                  : "저장해두려는 이유, 눈에 띈 포인트, 나중에 어디에 써먹을지 기록하세요."
              }
            />
          </div>

          <div className="field">
            <label htmlFor="capture-tags">태그 (선택, 쉼표 구분)</label>
            <input
              id="capture-tags"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="ai, paper, graph"
            />
          </div>

          <div className="capture-footer">
            <span className="muted-xs">
              <Sparkles size={12} />
              {mode === "pdf"
                ? "PDF 원본 보관 + 본문 추출 후 3채널 임베딩 인덱싱"
                : mode === "bibtex"
                  ? "Zotero / Google Scholar / arXiv .bib 일괄 임포트 지원"
                  : "Inbox로 저장되며 원문을 자동 추출해 인덱싱합니다."}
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
                disabled={
                  submitting ||
                  (mode === "pdf" && !pdfFile) ||
                  (mode === "bibtex" && !bibtex.trim())
                }
              >
                {submitting && <Loader2 size={14} className="spin" />}
                {submitting
                  ? "처리 & 인덱싱 중..."
                  : mode === "pdf"
                    ? "PDF 업로드"
                    : mode === "bibtex"
                      ? `BibTeX 임포트${bibtexEntryCount > 1 ? ` (${bibtexEntryCount})` : ""}`
                      : "Weft에 저장"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
