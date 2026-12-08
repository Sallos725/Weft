import {
  Background,
  Controls,
  type Edge,
  Handle,
  MarkerType,
  MiniMap,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowRight,
  Compass,
  ExternalLink,
  Layers,
  Magnet,
  Network,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildClusterForceLayout,
  buildPipelineHierarchyLayout,
  type ClusterInfo,
  type ClusterTarget,
  detectClusters,
  type PositionedNode,
  stepForceSimulation,
} from "../lib/graph-layout";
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
  paper: "#c084fc",
  article: "#34d399",
  video: "#fb7185",
  bookmark: "#fbbf24",
  note: "#a1a1aa",
};

type LayoutMode = "cluster" | "pipeline";

interface ItemNodeData extends Record<string, unknown> {
  item: ItemSummary;
  clusterColor: string;
  degree: number;
  isHighlighted: boolean;
  isAnchor: boolean;
  isLight: boolean;
}

interface HaloNodeData extends Record<string, unknown> {
  label: string;
  color: string;
  count: number;
}

const GraphItemNode = memo(function GraphItemNode({ data }: NodeProps) {
  const { item, clusterColor, degree, isHighlighted, isAnchor, isLight } =
    data as ItemNodeData;

  const subtitle =
    item.inputs.length > 0 || item.outputs.length > 0
      ? `${item.inputs[0] ?? "*"} -> ${item.outputs[0] ?? "*"}`
      : item.metadata.language ?? item.metadata.siteName ?? item.status;

  return (
    <div
      className={`graph-node-shell ${isAnchor ? "anchor" : ""} ${isHighlighted ? "" : "dimmed"}`}
      style={{
        background: isLight ? "#ffffff" : "#141418",
        color: isLight ? "#18181b" : "#f4f4f5",
        borderColor: isAnchor
          ? clusterColor
          : isLight
            ? "rgba(15,23,42,0.14)"
            : "rgba(255,255,255,0.11)",
        borderStyle: item.status === "inbox" && !isAnchor ? "dashed" : "solid",
        boxShadow: isAnchor
          ? `0 0 0 3px ${clusterColor}33, 0 12px 28px rgba(0,0,0,0.42)`
          : isLight
            ? "0 3px 12px rgba(15,23,42,0.06)"
            : "0 6px 20px rgba(0,0,0,0.32)",
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="graph-handle"
        isConnectable={false}
      />
      <div
        className="graph-node-card"
        style={{ borderLeft: `3.5px solid ${clusterColor}` }}
      >
        <div className="graph-node-top">
          <span
            className="graph-node-kind"
            style={{ color: KIND_HEX[item.kind] }}
          >
            <KindIcon kind={item.kind} size={11} />{" "}
            {KIND_META[item.kind].short}
          </span>
          {degree > 0 && <span className="graph-degree-badge">{degree}</span>}
        </div>
        <div className="graph-node-title">{item.title}</div>
        <div className="graph-node-io">{subtitle}</div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="graph-handle"
        isConnectable={false}
      />
    </div>
  );
});

const ClusterHaloNode = memo(function ClusterHaloNode({ data }: NodeProps) {
  const { label, color, count } = data as HaloNodeData;
  return (
    <div className="cluster-halo-label" style={{ color }}>
      <span className="legend-dot" style={{ backgroundColor: color }} />
      <span>{label}</span>
      <span className="cluster-halo-count">{count}</span>
    </div>
  );
});

const NODE_TYPES = {
  itemNode: GraphItemNode,
  clusterHalo: ClusterHaloNode,
};

interface GraphViewProps {
  graph: GraphData;
  theme: "dark" | "light";
  onSelectItem: (item: ItemSummary) => void;
  onOpenCapture: () => void;
}

function computeHaloBounds(
  bodies: PositionedNode[],
  clusters: ClusterInfo[],
): Map<string, { x: number; y: number; width: number; height: number; cluster: ClusterInfo; count: number }> {
  const byCluster = new Map<string, PositionedNode[]>();
  for (const b of bodies) {
    const list = byCluster.get(b.clusterId) ?? [];
    list.push(b);
    byCluster.set(b.clusterId, list);
  }

  const result = new Map<
    string,
    { x: number; y: number; width: number; height: number; cluster: ClusterInfo; count: number }
  >();
  const CARD_W = 256;
  const CARD_H = 102;
  const PAD_X = 36;
  const PAD_TOP = 46;
  const PAD_BOT = 30;

  for (const cluster of clusters) {
    const members = byCluster.get(cluster.id);
    if (!members || members.length < 2) continue;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const m of members) {
      if (m.x < minX) minX = m.x;
      if (m.y < minY) minY = m.y;
      if (m.x + CARD_W > maxX) maxX = m.x + CARD_W;
      if (m.y + CARD_H > maxY) maxY = m.y + CARD_H;
    }

    result.set(`bg-${cluster.id}`, {
      x: minX - PAD_X,
      y: minY - PAD_TOP,
      width: maxX - minX + PAD_X * 2,
      height: maxY - minY + PAD_TOP + PAD_BOT,
      cluster,
      count: members.length,
    });
  }

  return result;
}

function GraphCanvasInner({
  graph,
  theme,
  onSelectItem,
  onOpenCapture,
}: GraphViewProps) {
  const { fitView } = useReactFlow();
  const isLight = theme === "light";

  const [layoutMode, setLayoutMode] = useState<LayoutMode>("cluster");
  const [physicsEnabled, setPhysicsEnabled] = useState(true);
  const [showClusterHalos, setShowClusterHalos] = useState(true);
  const [activeClusterId, setActiveClusterId] = useState<string | null>(null);
  const [hiddenKinds, setHiddenKinds] = useState<Set<ItemKind>>(new Set());
  const [searchText, setSearchText] = useState("");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const bodiesRef = useRef<PositionedNode[]>([]);
  const centroidsRef = useRef<Map<string, ClusterTarget>>(new Map());
  const draggingIdRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);

  const { clusters, nodeClusterMap, degreeMap } = useMemo(
    () => detectClusters(graph.nodes, graph.edges),
    [graph.nodes, graph.edges],
  );

  const { visibleItems, visibleEdges } = useMemo(() => {
    const items = graph.nodes.filter((item) => {
      if (hiddenKinds.has(item.kind)) return false;
      if (activeClusterId) {
        const c = nodeClusterMap.get(item.id);
        if (c?.id !== activeClusterId) return false;
      }
      return true;
    });
    const visibleIds = new Set(items.map((i) => i.id));
    const filteredEdges = graph.edges.filter(
      (e) => visibleIds.has(e.sourceItemId) && visibleIds.has(e.targetItemId),
    );
    return { visibleItems: items, visibleEdges: filteredEdges };
  }, [graph.nodes, graph.edges, hiddenKinds, activeClusterId, nodeClusterMap]);

  const neighborMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const item of visibleItems) map.set(item.id, new Set([item.id]));
    for (const e of visibleEdges) {
      map.get(e.sourceItemId)?.add(e.targetItemId);
      map.get(e.targetItemId)?.add(e.sourceItemId);
    }
    return map;
  }, [visibleItems, visibleEdges]);

  // While dragging, lock highlight anchor to the dragged node to avoid hover flicker
  const highlightAnchorId = draggingId ?? hoveredId ?? focusedId;
  const searchLower = searchText.trim().toLowerCase();

  const visibleClusters = useMemo(() => {
    if (!activeClusterId) return clusters;
    return clusters.filter((c) => c.id === activeClusterId);
  }, [clusters, activeClusterId]);

  const buildInitialFlowNodes = useCallback(
    (bodies: PositionedNode[]): Node[] => {
      const itemById = new Map(visibleItems.map((i) => [i.id, i]));
      const activeNeighbors = highlightAnchorId
        ? neighborMap.get(highlightAnchorId) ?? null
        : null;

      const cardNodes: Node[] = bodies
        .map((body): Node | null => {
          const item = itemById.get(body.id);
          if (!item) return null;
          const cluster = nodeClusterMap.get(item.id);
          const clusterColor = cluster?.color ?? KIND_HEX[item.kind];
          const degree = degreeMap.get(item.id) ?? 0;

          const matchesSearch =
            !searchLower ||
            item.title.toLowerCase().includes(searchLower) ||
            item.tags.some((t) => t.toLowerCase().includes(searchLower));

          const isHighlighted = activeNeighbors
            ? activeNeighbors.has(item.id)
            : matchesSearch;
          const isAnchor = highlightAnchorId === item.id;

          return {
            id: item.id,
            type: "itemNode",
            position: { x: body.x, y: body.y },
            draggable: true,
            zIndex: isAnchor ? 20 : isHighlighted ? 10 : 1,
            data: {
              item,
              clusterColor,
              degree,
              isHighlighted,
              isAnchor,
              isLight,
            } satisfies ItemNodeData,
          };
        })
        .filter((n): n is Node => n !== null);

      const haloNodes: Node[] = [];
      if (showClusterHalos && layoutMode === "cluster") {
        const bounds = computeHaloBounds(bodies, visibleClusters);
        for (const [id, b] of bounds.entries()) {
          haloNodes.push({
            id,
            type: "clusterHalo",
            position: { x: b.x, y: b.y },
            draggable: false,
            selectable: false,
            focusable: false,
            zIndex: -10,
            data: {
              label: b.cluster.label,
              color: b.cluster.color,
              count: b.count,
            } satisfies HaloNodeData,
            style: {
              width: b.width,
              height: b.height,
              borderRadius: 20,
              background: isLight
                ? `${b.cluster.color}0d`
                : `${b.cluster.color}10`,
              border: `1px dashed ${b.cluster.color}48`,
              pointerEvents: "none",
              padding: 0,
            },
          });
        }
      }

      return [...haloNodes, ...cardNodes];
    },
    [
      visibleItems,
      highlightAnchorId,
      neighborMap,
      nodeClusterMap,
      degreeMap,
      searchLower,
      isLight,
      showClusterHalos,
      layoutMode,
      visibleClusters,
    ],
  );

  const buildFlowEdges = useCallback((): Edge[] => {
    return visibleEdges.map((rel) => {
      const color = EDGE_COLORS[rel.relationType] ?? "#94a3b8";
      const touchesAnchor =
        !highlightAnchorId ||
        rel.sourceItemId === highlightAnchorId ||
        rel.targetItemId === highlightAnchorId;
      const showLabel = Boolean(highlightAnchorId && touchesAnchor);

      return {
        id: rel.id,
        source: rel.sourceItemId,
        target: rel.targetItemId,
        label: showLabel ? rel.relationType : undefined,
        animated:
          touchesAnchor &&
          (rel.relationType === "feeds_into" ||
            rel.relationType === "implements" ||
            Boolean(highlightAnchorId)),
        style: {
          stroke: color,
          strokeWidth: touchesAnchor ? (highlightAnchorId ? 2.5 : 1.7) : 1,
          opacity: touchesAnchor ? (highlightAnchorId ? 0.96 : 0.5) : 0.08,
        },
        labelStyle: {
          fill: color,
          fontSize: 10.5,
          fontWeight: 600,
        },
        labelBgStyle: {
          fill: isLight ? "#fafaf9" : "#09090b",
          fillOpacity: 0.94,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color,
          width: 15,
          height: 15,
        },
      };
    });
  }, [visibleEdges, highlightAnchorId, isLight]);

  const computeAndApplyLayout = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (layoutMode === "cluster") {
      const { bodies, centroids } = buildClusterForceLayout(
        visibleItems,
        visibleEdges,
        visibleClusters,
        nodeClusterMap,
      );
      bodiesRef.current = bodies;
      centroidsRef.current = centroids;
    } else {
      const bodies = buildPipelineHierarchyLayout(
        visibleItems,
        visibleEdges,
        nodeClusterMap,
      );
      bodiesRef.current = bodies;
      centroidsRef.current = new Map();
    }

    setNodes(buildInitialFlowNodes(bodiesRef.current));
    setEdges(buildFlowEdges());
    requestAnimationFrame(() => {
      void fitView({ padding: 0.16, duration: 320 });
    });
  }, [
    layoutMode,
    visibleItems,
    visibleEdges,
    visibleClusters,
    nodeClusterMap,
    buildInitialFlowNodes,
    buildFlowEdges,
    setNodes,
    setEdges,
    fitView,
  ]);

  // Only recompute layout when structural graph or layout mode changes
  useEffect(() => {
    computeAndApplyLayout();
  }, [layoutMode, visibleItems, visibleEdges, visibleClusters, nodeClusterMap]);

  // Patch visual highlight/theme/halo flags in-place without recreating positions or dragging state
  useEffect(() => {
    const activeNeighbors = highlightAnchorId
      ? neighborMap.get(highlightAnchorId) ?? null
      : null;

    setNodes((prev) => {
      const hasHalosNow = prev.some((n) => n.type === "clusterHalo");
      const wantHalos = showClusterHalos && layoutMode === "cluster";

      // If halo toggle changed, rebuild halo list once while preserving card positions
      if (hasHalosNow !== wantHalos && bodiesRef.current.length > 0) {
        return buildInitialFlowNodes(bodiesRef.current);
      }

      return prev.map((n) => {
        if (n.type !== "itemNode") return n;
        const d = n.data as ItemNodeData;
        const matchesSearch =
          !searchLower ||
          d.item.title.toLowerCase().includes(searchLower) ||
          d.item.tags.some((t) => t.toLowerCase().includes(searchLower));
        const isHighlighted = activeNeighbors
          ? activeNeighbors.has(n.id)
          : matchesSearch;
        const isAnchor = highlightAnchorId === n.id;

        if (
          d.isHighlighted === isHighlighted &&
          d.isAnchor === isAnchor &&
          d.isLight === isLight
        ) {
          return n;
        }

        return {
          ...n,
          zIndex: isAnchor ? 20 : isHighlighted ? 10 : 1,
          data: {
            ...d,
            isHighlighted,
            isAnchor,
            isLight,
          },
        };
      });
    });

    setEdges(buildFlowEdges());
  }, [
    highlightAnchorId,
    searchLower,
    isLight,
    showClusterHalos,
    layoutMode,
    neighborMap,
    buildInitialFlowNodes,
    buildFlowEdges,
    setNodes,
    setEdges,
  ]);

  // Lightweight position-only patch during live physics — NEVER touches the dragged node or data objects!
  const patchPositionsOnly = useCallback(
    (updateHalos: boolean) => {
      const posById = new Map(bodiesRef.current.map((b) => [b.id, b]));
      const haloBounds =
        updateHalos && showClusterHalos && layoutMode === "cluster"
          ? computeHaloBounds(bodiesRef.current, visibleClusters)
          : null;

      setNodes((prev) => {
        let anyChanged = false;
        const next = prev.map((n) => {
          if (n.id === draggingIdRef.current) {
            return n; // React Flow owns the actively dragged node's position
          }

          if (n.type === "clusterHalo" && haloBounds) {
            const b = haloBounds.get(n.id);
            if (!b) return n;
            if (
              Math.abs(n.position.x - b.x) < 0.5 &&
              Math.abs(n.position.y - b.y) < 0.5 &&
              Math.abs(Number(n.style?.width ?? 0) - b.width) < 0.5 &&
              Math.abs(Number(n.style?.height ?? 0) - b.height) < 0.5
            ) {
              return n;
            }
            anyChanged = true;
            return {
              ...n,
              position: { x: b.x, y: b.y },
              style: {
                ...n.style,
                width: b.width,
                height: b.height,
              },
            };
          }

          const body = posById.get(n.id);
          if (!body) return n;
          if (
            Math.abs(n.position.x - body.x) < 0.25 &&
            Math.abs(n.position.y - body.y) < 0.25
          ) {
            return n;
          }
          anyChanged = true;
          return {
            ...n,
            position: { x: body.x, y: body.y },
          };
        });
        return anyChanged ? next : prev;
      });
    },
    [showClusterHalos, layoutMode, visibleClusters, setNodes],
  );

  const kickPhysicsLoop = useCallback(
    (maxFrames = 65) => {
      if (!physicsEnabled || layoutMode !== "cluster") return;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);

      let frame = 0;
      const tick = () => {
        const energy = stepForceSimulation(
          bodiesRef.current,
          visibleEdges,
          centroidsRef.current,
          {
            pinnedId: draggingIdRef.current,
            alpha: draggingIdRef.current
              ? 0.22
              : 0.2 * (1 - frame / (maxFrames + 10)),
          },
        );

        // Update halos every 3rd frame to keep 60fps silky smooth
        patchPositionsOnly(frame % 3 === 0);
        frame++;

        if (
          draggingIdRef.current !== null ||
          (frame < maxFrames && energy > 1.2)
        ) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          patchPositionsOnly(true);
          rafRef.current = null;
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [physicsEnabled, layoutMode, visibleEdges, patchPositionsOnly],
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleNodeDragStart = (_evt: unknown, node: Node) => {
    if (node.type !== "itemNode") return;
    draggingIdRef.current = node.id;
    setDraggingId(node.id);
    setHoveredId(null);
    kickPhysicsLoop(80);
  };

  const handleNodeDrag = (_evt: unknown, node: Node) => {
    if (node.type !== "itemNode") return;
    const body = bodiesRef.current.find((b) => b.id === node.id);
    if (body) {
      body.x = node.position.x;
      body.y = node.position.y;
      body.vx = 0;
      body.vy = 0;
    }
  };

  const handleNodeDragStop = (_evt: unknown, node: Node) => {
    if (node.type !== "itemNode") return;
    const body = bodiesRef.current.find((b) => b.id === node.id);
    if (body) {
      body.x = node.position.x;
      body.y = node.position.y;
      body.vx = 0;
      body.vy = 0;
    }
    draggingIdRef.current = null;
    setDraggingId(null);
    if (physicsEnabled && layoutMode === "cluster") {
      kickPhysicsLoop(40);
    } else {
      patchPositionsOnly(true);
    }
  };

  const toggleKind = (kind: ItemKind) => {
    setHiddenKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  const focusedItem = useMemo(
    () =>
      focusedId ? visibleItems.find((i) => i.id === focusedId) ?? null : null,
    [focusedId, visibleItems],
  );

  const focusedRelations = useMemo(() => {
    if (!focusedId) return [];
    return visibleEdges.filter(
      (e) => e.sourceItemId === focusedId || e.targetItemId === focusedId,
    );
  }, [focusedId, visibleEdges]);

  if (graph.nodes.length === 0) {
    return (
      <div className="empty-hero">
        <h2>지식 그래프가 아직 비어 있습니다</h2>
        <p className="muted">
          레포지토리, 논문, 아티클, 메모를 저장하고 <code>feeds_into</code> ·{" "}
          <code>implements</code> · <code>similar_to</code>로 연결하면 여기에
          인터랙티브 클러스터 맵이 그려집니다.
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
        <div className="graph-toolbar-left">
          <div className="segmented-control compact">
            <button
              type="button"
              className={`seg-btn ${layoutMode === "cluster" ? "active" : ""}`}
              onClick={() => setLayoutMode("cluster")}
            >
              <Network size={13} /> 클러스터 Force
            </button>
            <button
              type="button"
              className={`seg-btn ${layoutMode === "pipeline" ? "active" : ""}`}
              onClick={() => setLayoutMode("pipeline")}
            >
              <Layers size={13} /> 파이프라인 계층
            </button>
          </div>

          {layoutMode === "cluster" && (
            <>
              <button
                type="button"
                className={`rerank-switch ${physicsEnabled ? "on" : "off"}`}
                onClick={() => setPhysicsEnabled((v) => !v)}
                aria-pressed={physicsEnabled}
                title="켜면 노드를 끌 때 연결된 이웃 노드가 탄성 있게 따라 움직입니다"
              >
                <Magnet size={12} />
                <span>Physics: {physicsEnabled ? "ON" : "OFF"}</span>
              </button>

              <button
                type="button"
                className={`rerank-switch ${showClusterHalos ? "on" : "off"}`}
                onClick={() => setShowClusterHalos((v) => !v)}
                aria-pressed={showClusterHalos}
              >
                <span>그룹 영역: {showClusterHalos ? "ON" : "OFF"}</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={computeAndApplyLayout}
            title="레이아웃 다시 계산"
          >
            <RefreshCw size={13} /> 재정렬
          </button>
        </div>

        <div className="graph-toolbar-right">
          <div className="graph-search-box">
            <Search size={13} className="muted" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="그래프 내 노드 하이라이트..."
            />
            {searchText && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSearchText("")}
                aria-label="Clear graph search"
              >
                <X size={12} />
              </button>
            )}
          </div>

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
                  {KIND_META[kind].short}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="cluster-pill-bar">
        <span className="cluster-bar-title">
          <Compass size={13} /> 클러스터 ({clusters.length})
        </span>
        <button
          type="button"
          className={`cluster-chip ${activeClusterId === null ? "active" : ""}`}
          onClick={() => {
            setActiveClusterId(null);
            setFocusedId(null);
          }}
        >
          전체 ({graph.nodes.length})
        </button>
        {clusters.map((c) => {
          const active = activeClusterId === c.id;
          return (
            <button
              key={c.id}
              type="button"
              className={`cluster-chip ${active ? "active" : ""}`}
              style={
                active
                  ? {
                      borderColor: c.color,
                      background: `${c.color}20`,
                    }
                  : undefined
              }
              onClick={() => {
                setActiveClusterId(active ? null : c.id);
                setFocusedId(null);
              }}
            >
              <span
                className="legend-dot"
                style={{ backgroundColor: c.color }}
              />
              <span>{c.label}</span>
              <span className="cluster-chip-cnt">{c.nodeIds.length}</span>
            </button>
          );
        })}
      </div>

      <div className="graph-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStart={handleNodeDragStart}
          onNodeDrag={handleNodeDrag}
          onNodeDragStop={handleNodeDragStop}
          onNodeMouseEnter={(_evt, node) => {
            if (draggingIdRef.current) return;
            if (node.type === "itemNode") setHoveredId(node.id);
          }}
          onNodeMouseLeave={() => {
            if (draggingIdRef.current) return;
            setHoveredId(null);
          }}
          onNodeClick={(_evt, node) => {
            if (node.type !== "itemNode") return;
            setFocusedId((prev) => (prev === node.id ? null : node.id));
          }}
          onNodeDoubleClick={(_evt, node) => {
            if (node.type !== "itemNode") return;
            const item = (node.data as ItemNodeData).item;
            if (item) onSelectItem(item);
          }}
          onPaneClick={() => setFocusedId(null)}
          nodesDraggable
          fitView
        >
          <Background color={isLight ? "#d4d4d8" : "#27272a"} gap={24} />
          <Controls />
          <MiniMap
            nodeColor={(n) => {
              if (n.type !== "itemNode") return "transparent";
              const d = n.data as ItemNodeData;
              return d?.clusterColor ?? "#71717a";
            }}
            maskColor={
              isLight ? "rgba(250, 250, 249, 0.78)" : "rgba(9, 9, 11, 0.8)"
            }
            style={{
              background: isLight ? "#f4f4f2" : "#111114",
            }}
          />
        </ReactFlow>

        {focusedItem ? (
          <div className="graph-inspector-card">
            <div className="graph-inspector-head">
              <div>
                <span className={`kind-chip kind-${focusedItem.kind}`}>
                  <KindIcon kind={focusedItem.kind} size={11} />
                  {KIND_META[focusedItem.kind].label}
                </span>
                <h3>{focusedItem.title}</h3>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setFocusedId(null)}
                aria-label="포커스 해제"
              >
                <X size={14} />
              </button>
            </div>

            <p className="graph-inspector-summary">
              {focusedItem.summary || focusedItem.description}
            </p>

            {focusedRelations.length > 0 && (
              <div className="graph-inspector-rels">
                {focusedRelations.slice(0, 5).map((rel) => {
                  const isOut = rel.sourceItemId === focusedItem.id;
                  return (
                    <div key={rel.id} className="inspector-rel-line">
                      <span className="rel-type-pill">{rel.relationType}</span>
                      <ArrowRight size={11} className="muted" />
                      <button
                        type="button"
                        className="ghost-link-btn"
                        onClick={() =>
                          setFocusedId(
                            isOut ? rel.targetItemId : rel.sourceItemId,
                          )
                        }
                      >
                        {isOut ? rel.targetTitle : rel.sourceTitle}
                      </button>
                    </div>
                  );
                })}
                {focusedRelations.length > 5 && (
                  <span className="muted-xs">
                    +{focusedRelations.length - 5}개 연결 더 있음
                  </span>
                )}
              </div>
            )}

            <div className="graph-inspector-actions">
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => onSelectItem(focusedItem)}
              >
                <SlidersHorizontal size={12} /> 상세 · 편집 열기
              </button>
              {focusedItem.url && (
                <a
                  href={focusedItem.url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-ghost btn-xs"
                >
                  <ExternalLink size={12} /> 원본
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="graph-hint-pill">
            드래그로 노드 이동 · 호버/클릭으로 1-hop 연결 집중 · 더블클릭으로
            상세 열기
          </div>
        )}
      </div>
    </div>
  );
}

export function GraphView(props: GraphViewProps) {
  return (
    <ReactFlowProvider>
      <GraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
