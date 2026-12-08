import {
  Background,
  Controls,
  type Edge,
  MarkerType,
  MiniMap,
  type Node,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo, useState } from "react";
import type { GraphData, ItemKind, ItemSummary, RelationType } from "../types";
import { KIND_META, KindIcon } from "./KindBadge";

const EDGE_COLORS: Record<RelationType, string> = {
  feeds_into: "#10b981",
  implements: "#a855f7",
  explains: "#38bdf8",
  reviews: "#06b6d4",
  extends: "#6366f1",
  wraps: "#c084fc",
  uses: "#818cf8",
  cites: "#94a3b8",
  similar_to: "#f59e0b",
  alternative_to: "#f43f5e",
  related_to: "#64748b",
};

const KIND_HEX: Record<ItemKind, string> = {
  github_repo: "#38bdf8",
  paper: "#a855f7",
  article: "#10b981",
  video: "#f43f5e",
  bookmark: "#f59e0b",
  note: "#94a3b8",
};

interface GraphViewProps {
  graph: GraphData;
  theme: "dark" | "light";
  onSelectItem: (item: ItemSummary) => void;
  onOpenCapture: () => void;
}

export function GraphView({
  graph,
  theme,
  onSelectItem,
  onOpenCapture,
}: GraphViewProps) {
  const [hiddenKinds, setHiddenKinds] = useState<Set<ItemKind>>(new Set());

  const toggleKind = (kind: ItemKind) => {
    setHiddenKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  const { nodes, edges } = useMemo(() => {
    const visibleNodes = graph.nodes.filter((n) => !hiddenKinds.has(n.kind));
    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const visibleEdges = graph.edges.filter(
      (e) => visibleIds.has(e.sourceItemId) && visibleIds.has(e.targetItemId),
    );

    const incomingCount = new Map<string, number>();
    for (const e of visibleEdges) {
      if (e.relationType === "feeds_into") {
        incomingCount.set(
          e.targetItemId,
          (incomingCount.get(e.targetItemId) ?? 0) + 1,
        );
      }
    }

    const sorted = [...visibleNodes].sort(
      (a, b) => (incomingCount.get(a.id) ?? 0) - (incomingCount.get(b.id) ?? 0),
    );

    const cols = Math.max(1, Math.ceil(Math.sqrt(sorted.length)));
    const isLight = theme === "light";

    const flowNodes: Node[] = sorted.map((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const subtitle =
        item.inputs.length > 0 || item.outputs.length > 0
          ? `${item.inputs.join(", ") || "*"} -> ${item.outputs.join(", ") || "*"}`
          : item.metadata.language ?? item.metadata.siteName ?? item.status;

      return {
        id: item.id,
        position: { x: col * 330, y: row * 175 },
        data: {
          label: (
            <div className="graph-node-card">
              <div
                className="graph-node-kind"
                style={{ color: KIND_HEX[item.kind] }}
              >
                <KindIcon kind={item.kind} size={11} />{" "}
                {KIND_META[item.kind].label}
              </div>
              <div className="graph-node-title">{item.title}</div>
              <div className="graph-node-io">{subtitle}</div>
            </div>
          ),
          item,
        },
        style: {
          background: isLight ? "#ffffff" : "#141418",
          color: isLight ? "#0f172a" : "#f4f4f5",
          border: `1.5px ${item.status === "inbox" ? "dashed" : "solid"} ${KIND_HEX[item.kind]}`,
          borderRadius: 12,
          width: 265,
          padding: 0,
          boxShadow: isLight
            ? "0 4px 14px rgba(15,23,42,0.06)"
            : "0 8px 24px rgba(0,0,0,0.35)",
        },
      };
    });

    const flowEdges: Edge[] = visibleEdges.map((rel) => {
      const color = EDGE_COLORS[rel.relationType] ?? "#94a3b8";
      return {
        id: rel.id,
        source: rel.sourceItemId,
        target: rel.targetItemId,
        label: rel.relationType,
        animated:
          rel.relationType === "feeds_into" || rel.relationType === "implements",
        style: { stroke: color, strokeWidth: 2 },
        labelStyle: { fill: color, fontSize: 11, fontWeight: 600 },
        labelBgStyle: {
          fill: isLight ? "#fafaf9" : "#09090b",
          fillOpacity: 0.92,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color,
        },
      };
    });

    return { nodes: flowNodes, edges: flowEdges };
  }, [graph, hiddenKinds, theme]);

  if (graph.nodes.length === 0) {
    return (
      <div className="empty-hero">
        <h2>지식 그래프가 아직 비어 있습니다</h2>
        <p className="muted">
          레포지토리, 논문, 아티클, 메모를 저장하고 <code>feeds_into</code> ·{" "}
          <code>implements</code> · <code>similar_to</code>로 연결하면 여기에
          인터랙티브 맵이 그려집니다.
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpenCapture}
        >
          첫 아이템 캡처하기
        </button>
      </div>
    );
  }

  return (
    <div className="graph-stage">
      <div className="graph-toolbar">
        <div className="graph-kind-filters">
          {(Object.keys(KIND_HEX) as ItemKind[]).map((kind) => {
            const active = !hiddenKinds.has(kind);
            return (
              <button
                key={kind}
                type="button"
                className={`graph-filter-chip ${active ? "on" : "off"}`}
                onClick={() => toggleKind(kind)}
                aria-pressed={active}
              >
                <span
                  className="legend-dot"
                  style={{ backgroundColor: KIND_HEX[kind] }}
                />
                {KIND_META[kind].label}
              </button>
            );
          })}
        </div>
        <div className="graph-edge-legend">
          {(
            [
              "feeds_into",
              "implements",
              "explains",
              "similar_to",
              "alternative_to",
            ] as RelationType[]
          ).map((type) => (
            <span key={type} className="legend-item">
              <span
                className="legend-line"
                style={{ backgroundColor: EDGE_COLORS[type] }}
              />
              {type}
            </span>
          ))}
        </div>
      </div>

      <div className="graph-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          onNodeClick={(_evt, node) => {
            const item = (node.data as { item?: ItemSummary }).item;
            if (item) onSelectItem(item);
          }}
        >
          <Background
            color={theme === "light" ? "#d4d4d8" : "#27272a"}
            gap={22}
          />
          <Controls />
          <MiniMap
            nodeColor={(n) => {
              const item = (n.data as { item?: ItemSummary }).item;
              return item ? KIND_HEX[item.kind] : "#71717a";
            }}
            maskColor={
              theme === "light"
                ? "rgba(250, 250, 249, 0.75)"
                : "rgba(9, 9, 11, 0.78)"
            }
            style={{
              background: theme === "light" ? "#f4f4f2" : "#111114",
            }}
          />
        </ReactFlow>
      </div>
    </div>
  );
}
