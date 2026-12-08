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
import { useMemo } from "react";
import type { GraphData, ItemKind, ItemSummary, RelationType } from "../types";

const EDGE_COLORS: Record<RelationType, string> = {
  feeds_into: "#10b981",
  implements: "#a855f7",
  explains: "#38bdf8",
  reviews: "#22d3ee",
  extends: "#60a5fa",
  wraps: "#c084fc",
  uses: "#818cf8",
  cites: "#94a3b8",
  similar_to: "#f59e0b",
  alternative_to: "#f43f5e",
  related_to: "#64748b",
};

const KIND_BORDERS: Record<ItemKind, string> = {
  github_repo: "#38bdf8",
  paper: "#a855f7",
  article: "#10b981",
  video: "#f43f5e",
  bookmark: "#f59e0b",
  note: "#94a3b8",
};

interface GraphViewProps {
  graph: GraphData;
  onSelectItem: (item: ItemSummary) => void;
}

export function GraphView({ graph, onSelectItem }: GraphViewProps) {
  const { nodes, edges } = useMemo(() => {
    const incomingCount = new Map<string, number>();
    for (const e of graph.edges) {
      if (e.relationType === "feeds_into") {
        incomingCount.set(
          e.targetItemId,
          (incomingCount.get(e.targetItemId) ?? 0) + 1,
        );
      }
    }

    const sorted = [...graph.nodes].sort(
      (a, b) => (incomingCount.get(a.id) ?? 0) - (incomingCount.get(b.id) ?? 0),
    );

    const cols = Math.max(1, Math.ceil(Math.sqrt(sorted.length)));
    const flowNodes: Node[] = sorted.map((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const subtitle =
        item.inputs.length > 0 || item.outputs.length > 0
          ? `${item.inputs.join(", ") || "*"} -> ${item.outputs.join(", ") || "*"}`
          : item.metadata.language ?? item.metadata.siteName ?? item.status;

      return {
        id: item.id,
        position: { x: col * 320, y: row * 175 },
        data: {
          label: (
            <div className="graph-node-card">
              <div className="graph-node-kind">{item.kind}</div>
              <div className="graph-node-title">{item.title}</div>
              <div className="graph-node-io">{subtitle}</div>
            </div>
          ),
          item,
        },
        style: {
          background: "#161b26",
          color: "#e6edf7",
          border: `1.5px ${item.status === "inbox" ? "dashed" : "solid"} ${KIND_BORDERS[item.kind]}`,
          borderRadius: 10,
          width: 260,
          padding: 0,
        },
      };
    });

    const flowEdges: Edge[] = graph.edges.map((rel) => {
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
        labelBgStyle: { fill: "#0f131c", fillOpacity: 0.9 },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color,
        },
      };
    });

    return { nodes: flowNodes, edges: flowEdges };
  }, [graph]);

  if (graph.nodes.length === 0) {
    return (
      <div className="empty-state">
        <p>아직 지식 그래프에 표시할 아이템이 없습니다.</p>
        <p className="muted">
          MCP에서 <code>inspect_url</code> → <code>save_item</code>으로 저장하거나
          상단 입력창·Bookmarklet으로 URL/메모를 추가해보세요.
        </p>
      </div>
    );
  }

  return (
    <div className="graph-wrapper">
      <div className="graph-legend">
        {(Object.entries(KIND_BORDERS) as Array<[ItemKind, string]>).map(
          ([kind, color]) => (
            <span key={kind} className="legend-item">
              <span
                className="legend-dot"
                style={{ border: `2px solid ${color}` }}
              />
              {kind}
            </span>
          ),
        )}
        <span className="muted">|</span>
        {(
          ["feeds_into", "implements", "explains", "similar_to", "alternative_to"] as RelationType[]
        ).map((type) => (
          <span key={type} className="legend-item">
            <span
              className="legend-dot"
              style={{ backgroundColor: EDGE_COLORS[type] }}
            />
            {type}
          </span>
        ))}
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
          <Background color="#243044" gap={20} />
          <Controls />
          <MiniMap
            nodeColor="#334155"
            maskColor="rgba(11, 15, 25, 0.75)"
            style={{ background: "#111622" }}
          />
        </ReactFlow>
      </div>
    </div>
  );
}
