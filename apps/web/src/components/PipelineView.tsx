import { ArrowRight, Link2, Loader2, Sparkles } from "lucide-react";
import { type FormEvent, useState } from "react";
import { api } from "../api";
import type { PipelineSuggestion } from "../types";
import { KIND_META, KindIcon } from "./KindBadge";

interface PipelineViewProps {
  onSelectItem: (id: string) => void;
  onRelationCreated: () => void;
  onNotify: (
    tone: "success" | "error" | "info",
    title: string,
    description?: string,
  ) => void;
}

export function PipelineView({
  onSelectItem,
  onRelationCreated,
  onNotify,
}: PipelineViewProps) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PipelineSuggestion | null>(null);
  const [linkingKey, setLinkingKey] = useState<string | null>(null);

  const runSearch = async (text: string) => {
    if (!text.trim()) return;
    setLoading(true);
    try {
      const res = await api.suggestPipeline(text.trim());
      setResult(res);
    } catch (err) {
      onNotify(
        "error",
        "파이프라인 분석 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  const handleConfirmLink = async (
    fromId: string,
    toId: string,
    fromTitle: string,
    toTitle: string,
    matchedOutputs: string[],
    matchedInputs: string[],
  ) => {
    const key = `${fromId}->${toId}`;
    setLinkingKey(key);
    try {
      await api.createRelation({
        source: fromId,
        target: toId,
        relationType: "feeds_into",
        reason: `I/O 매칭 확정: [${matchedOutputs.join(", ") || "output"}] -> [${matchedInputs.join(", ") || "input"}]`,
      });
      onRelationCreated();
      onNotify(
        "success",
        "파이프라인 엣지를 그래프에 확정했습니다",
        `${fromTitle} → ${toTitle}`,
      );
      await runSearch(query);
    } catch (err) {
      onNotify(
        "error",
        "연결 확정 실패",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLinkingKey(null);
    }
  };

  return (
    <div className="pipeline-page">
      <div className="page-hero-compact">
        <h1>Pipeline Studio</h1>
        <p className="muted">
          목표 워크플로우나 출발 아이템을 입력하면, 명시적 그래프 경로와 I/O
          시그니처 교차 매칭으로 조합 가능한 파이프라인을 찾아냅니다.
        </p>

        <form className="pipeline-search-bar" onSubmit={handleSubmit}>
          <Sparkles size={16} className="search-lead-icon" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="예: 단일 일러스트에서 Live2D 모델 자동화, 또는 shitagaki-lab/see-through"
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || !query.trim()}
          >
            {loading && <Loader2 size={14} className="spin" />}
            파이프라인 탐색
          </button>
        </form>

        <div className="example-row">
          <span className="muted-xs">예시 질의:</span>
          <button
            type="button"
            className="ghost-link-btn"
            onClick={() => {
              setQuery("단일 애니 일러스트에서 Live2D 모델 자동 생성");
              void runSearch("단일 애니 일러스트에서 Live2D 모델 자동 생성");
            }}
          >
            단일 일러스트 → Live2D 자동화
          </button>
          <button
            type="button"
            className="ghost-link-btn"
            onClick={() => {
              setQuery("shitagaki-lab/see-through");
              void runSearch("shitagaki-lab/see-through");
            }}
          >
            shitagaki-lab/see-through 이후 단계
          </button>
        </div>
      </div>

      {result && (
        <div className="pipeline-grid">
          <section className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>명시적 그래프 경로 (Explicit Multi-Hop Paths)</h2>
                <p className="muted-sm">
                  DB에 등록된 <code>feeds_into</code> · <code>extends</code> ·{" "}
                  <code>wraps</code> · <code>implements</code> 엣지 탐색 결과
                </p>
              </div>
            </div>

            {result.explicitPaths.length === 0 ? (
              <p className="muted-sm">
                아직 연결된 멀티홉 경로가 없습니다. 아래의 I/O 추천에서 연결을
                확정하거나 상세 창에서 엣지를 추가해보세요.
              </p>
            ) : (
              <div className="chain-list">
                {result.explicitPaths.map((path, idx) => (
                  <div key={idx} className="chain-track">
                    {path.map((step, sIdx) => (
                      <div key={step.item.id} className="chain-step">
                        {sIdx > 0 && (
                          <div className="chain-connector">
                            <span className="rel-type-pill">
                              {step.viaRelation?.relationType}
                            </span>
                            <ArrowRight size={13} />
                          </div>
                        )}
                        <button
                          type="button"
                          className="chain-node-btn"
                          onClick={() => onSelectItem(step.item.id)}
                        >
                          <KindIcon kind={step.item.kind} size={13} />
                          <span>{step.item.title}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <div>
                <h2>I/O 기반 잠재 연결 추천 (Inferred Cross-Match)</h2>
                <p className="muted-sm">
                  출발 아이템의 <code>outputs</code>와 다음 아이템의{" "}
                  <code>inputs</code> 벡터/토큰을 교차 분석한 추천입니다.
                </p>
              </div>
            </div>

            {result.inferredConnections.length === 0 ? (
              <p className="muted-sm">
                매칭되는 I/O 후보가 없습니다. 아이템에 Inputs / Outputs
                시그니처를 채워두면 자동으로 조합을 발견합니다.
              </p>
            ) : (
              <div className="inferred-list">
                {result.inferredConnections.map((conn) => {
                  const key = `${conn.from.id}->${conn.to.id}`;
                  const pct = Math.min(100, Math.round(conn.similarity * 100));
                  return (
                    <div key={key} className="inferred-card">
                      <div className="inferred-flow">
                        <button
                          type="button"
                          className="chain-node-btn"
                          onClick={() => onSelectItem(conn.from.id)}
                        >
                          <KindIcon kind={conn.from.kind} size={13} />
                          {conn.from.title}
                        </button>
                        <div className="inferred-mid">
                          <span className="io-preview-pill">
                            {conn.matchedOutputs.join(", ") || "output"}{" "}
                            <ArrowRight size={11} />{" "}
                            {conn.matchedInputs.join(", ") || "input"}
                          </span>
                          <div className="sim-bar">
                            <div
                              className="sim-bar-fill"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="muted-xs">매칭도 {pct}%</span>
                        </div>
                        <button
                          type="button"
                          className="chain-node-btn"
                          onClick={() => onSelectItem(conn.to.id)}
                        >
                          <KindIcon kind={conn.to.kind} size={13} />
                          {conn.to.title}
                        </button>
                      </div>

                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={linkingKey === key}
                        onClick={() =>
                          void handleConfirmLink(
                            conn.from.id,
                            conn.to.id,
                            conn.from.title,
                            conn.to.title,
                            conn.matchedOutputs,
                            conn.matchedInputs,
                          )
                        }
                      >
                        {linkingKey === key ? (
                          <Loader2 size={13} className="spin" />
                        ) : (
                          <Link2 size={13} />
                        )}
                        feeds_into 확정
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {result.relevantItems.length > 0 && (
            <section className="settings-card">
              <div className="settings-card-head">
                <div>
                  <h2>관련 핵심 아이템 ({result.relevantItems.length})</h2>
                </div>
              </div>
              <div className="compact-list">
                {result.relevantItems.map((entry) => (
                  <button
                    key={entry.item.id}
                    type="button"
                    className="compact-row-btn"
                    onClick={() => onSelectItem(entry.item.id)}
                  >
                    <span className={`kind-chip kind-${entry.item.kind}`}>
                      <KindIcon kind={entry.item.kind} size={11} />
                      {KIND_META[entry.item.kind].short}
                    </span>
                    <span className="compact-row-title">
                      {entry.item.title}
                    </span>
                    <span className="compact-row-summary">
                      {entry.item.summary || entry.item.description}
                    </span>
                    <span className="meta-pill">
                      {entry.score.toFixed(3)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
