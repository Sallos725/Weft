import {
  Background,
  Controls,
  type Edge,
  MarkerType,
  MiniMap,
  type Node,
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

interface GraphViewProps {
  graph: GraphData;
  theme: "dark" | "light";
  onSelectItem: (item: ItemSummary) => void;
  onOpenCapture: () => void;
}

function buildClusterGroupNodes(
  bodies: PositionedNode[],
  clusters: ClusterInfo[],
  isLight: boolean,
): Node[] {
  const byCluster = new Map<string, PositionedNode[]>();
  for (const b of bodies) {
    const list = byCluster.get(b.clusterId) ?? [];
    list.push(b);
    byCluster.set(b.clusterId, list);
  }

  const groupNodes: Node[] = [];
  const CARD_W = 258;
  const CARD_H = 104;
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

    const width = maxX - minX + PAD_X * 2;
    const height = maxY - minY + PAD_TOP + PAD_BOT;

    groupNodes.push({
      id: `bg-${cluster.id}`,
      position: { x: minX - PAD_X, y: minY - PAD_TOP },
      draggable: false,
      selectable: false,
      focusable: false,
      zIndex: -10,
      data: {
        label: (
          <div className="cluster-halo-label" style={{ color: cluster.color }}>
            <span
              className="legend-dot"
              style={{ backgroundColor: cluster.color }}
            />
            <span>{cluster.label}</span>
            <span className="cluster-halo-count">{members.length}</span>
          </div>
        ),
      },
      style: {
        width,
        height,
        borderRadius: 20,
        background: isLight
          ? `${cluster.color}0d`
          : `${cluster.color}10`,
        border: `1px dashed ${cluster.color}48`,
        pointerEvents: "none",
        padding: 0,
      },
    });
  }

  return groupNodes;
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

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const bodiesRef = useRef<PositionedNode[]>([]);
  const centroidsRef = useRef<Map<string, ClusterTarget>>(new Map());
  const draggingIdRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);

  // Detect communities across the full graph
  const { clusters, nodeClusterMap, degreeMap } = useMemo(
    () => detectClusters(graph.nodes, graph.edges),
    [graph.nodes, graph.edges],
  );

  // Visible subset after kind + cluster filter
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

  // Adjacency lookup for 1-hop hover/click highlight
  const neighborMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const item of visibleItems) map.set(item.id, new Set([item.id]));
    for (const e of visibleEdges) {
      map.get(e.sourceItemId)?.add(e.targetItemId);
      map.get(e.targetItemId)?.add(e.sourceItemId);
    }
    return map;
  }, [visibleItems, visibleEdges]);

  const highlightAnchorId = hoveredId ?? focusedId;
  const searchLower = searchText.trim().toLowerCase();

  const visibleClusters = useMemo(() => {
    if (!activeClusterId) return clusters;
    return clusters.filter((c) => c.id === activeClusterId);
  }, [clusters, activeClusterId]);

  const buildFlowNodes = useCallback(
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
          const deg = degreeMap.get(item.id) ?? 0;

          const matchesSearch =
            !searchLower ||
            item.title.toLowerCase().includes(searchLower) ||
            item.tags.some((t) => t.toLowerCase().includes(searchLower));

          const isHighlighted = activeNeighbors
            ? activeNeighbors.has(item.id)
            : matchesSearch;

          const isAnchor = highlightAnchorId === item.id;
          const subtitle =
            item.inputs.length > 0 || item.outputs.length > 0
              ? `${item.inputs[0] ?? "*"} -> ${item.outputs[0] ?? "*"}`
              : item.metadata.language ?? item.metadata.siteName ?? item.status;

          return {
            id: item.id,
            position: { x: body.x, y: body.y },
            draggable: true,
            zIndex: isAnchor ? 20 : isHighlighted ? 10 : 1,
            data: {
              label: (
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
                    {deg > 0 && (
                      <span className="graph-degree-badge">{deg}</span>
                    )}
                  </div>
                  <div className="graph-node-title">{item.title}</div>
                  <div className="graph-node-io">{subtitle}</div>
                </div>
              ),
              item,
            },
            style: {
              background: isLight ? "#ffffff" : "#141418",
              color: isLight ? "#18181b" : "#f4f4f5",
              border: isAnchor
                ? `2px solid ${clusterColor}`
                : `1px ${item.status === "inbox" ? "dashed" : "solid"} ${isLight ? "rgba(15,23,42,0.14)" : "rgba(255,255,255,0.11)"}`,
              borderRadius: 11,
              width: 256,
              padding: 0,
              opacity: isHighlighted ? 1 : 0.16,
              boxShadow: isAnchor
                ? `0 0 0 4px ${clusterColor}28, 0 12px 30px rgba(0,0,0,0.45)`
                : isLight
                  ? "0 3px 12px rgba(15,23,42,0.06)"
                  : "0 8px 22px rgba(0,0,0,0.34)",
              transition:
                draggingIdRef.current === item.id
                  ? "none"
                  : "opacity 0.16s ease, box-shadow 0.16s ease",
              cursor: "grab",
            },
          };
        })
        .filter((n): n is Node => n !== null);

      const halos =
        showClusterHalos && layoutMode === "cluster"
          ? buildClusterGroupNodes(bodies, visibleClusters, isLight)
          : [];

      return [...halos, ...cardNodes];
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
          strokeWidth: touchesAnchor ? (highlightAnchorId ? 2.6 : 1.7) : 1,
          opacity: touchesAnchor ? (highlightAnchorId ? 0.96 : 0.52) : 0.08,
          transition: "opacity 0.16s ease, stroke-width 0.16s ease",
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

    setNodes(buildFlowNodes(bodiesRef.current));
    setEdges(buildFlowEdges());
    requestAnimationFrame(() => {
      void fitView({ padding: 0.16, duration: 360 });
    });
  }, [
    layoutMode,
    visibleItems,
    visibleEdges,
    visibleClusters,
    nodeClusterMap,
    buildFlowNodes,
    buildFlowEdges,
    setNodes,
    setEdges,
    fitView,
  ]);

  // Recompute full layout only when structural inputs or layout mode change
  useEffect(() => {
    computeAndApplyLayout();
  }, [
    layoutMode,
    visibleItems,
    visibleEdges,
    visibleClusters,
    nodeClusterMap,
  ]);

  // Re-style nodes & edges smoothly on hover / focus / search / theme / halo toggle WITHOUT resetting dragged positions
  useEffect(() => {
    if (bodiesRef.current.length === 0) return;
    setNodes(buildFlowNodes(bodiesRef.current));
    setEdges(buildFlowEdges());
  }, [
    highlightAnchorId,
    searchLower,
    isLight,
    showClusterHalos,
    buildFlowNodes,
    buildFlowEdges,
    setNodes,
    setEdges,
  ]);

  // Live elastic physics loop while dragging or settling after drop
  const kickPhysicsLoop = useCallback(
    (maxFrames = 70) => {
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
            alpha: draggingIdRef.current ? 0.34 : 0.24 * (1 - frame / (maxFrames + 10)),
          },
        );

        setNodes(buildFlowNodes(bodiesRef.current));
        frame++;

        if (draggingIdRef.current !== null || (frame < maxFrames && energy > 0.6)) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          rafRef.current = null;
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [physicsEnabled, layoutMode, visibleEdges, buildFlowNodes, setNodes],
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleNodeDragStart = (_evt: unknown, node: Node) => {
    if (node.id.startsWith("bg-")) return;
    draggingIdRef.current = node.id;
    kickPhysicsLoop(90);
  };

  const handleNodeDrag = (_evt: unknown, node: Node) => {
    if (node.id.startsWith("bg-")) return;
    const body = bodiesRef.current.find((b) => b.id === node.id);
    if (body) {
      body.x = node.position.x;
      body.y = node.position.y;
      body.vx = 0;
      body.vy = 0;
    }
    if (!physicsEnabled && showClusterHalos && layoutMode === "cluster") {
      setNodes(buildFlowNodes(bodiesRef.current));
    }
  };

  const handleNodeDragStop = (_evt: unknown, node: Node) => {
    if (node.id.startsWith("bg-")) return;
    const body = bodiesRef.current.find((b) => b.id === node.id);
    if (body) {
      body.x = node.position.x;
      body.y = node.position.y;
    }
    draggingIdRef.current = null;
    if (physicsEnabled && layoutMode === "cluster") {
      kickPhysicsLoop(45);
    } else {
      setNodes(buildFlowNodes(bodiesRef.current));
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
    () => (focusedId ? visibleItems.find((i) => i.id === focusedId) ?? null : null),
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
      {/* Row 1: Controls, Layout, Physics, Search */}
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

      {/* Row 2: Auto-detected Cluster Pills */}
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

      {/* Main Interactive Canvas */}
      <div className="graph-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStart={handleNodeDragStart}
          onNodeDrag={handleNodeDrag}
          onNodeDragStop={handleNodeDragStop}
          onNodeMouseEnter={(_evt, node) => {
            if (!node.id.startsWith("bg-")) setHoveredId(node.id);
          }}
          onNodeMouseLeave={() => setHoveredId(null)}
          onNodeClick={(_evt, node) => {
            if (node.id.startsWith("bg-")) return;
            setFocusedId((prev) => (prev === node.id ? null : node.id));
          }}
          onNodeDoubleClick={(_evt, node) => {
            const item = (node.data as { item?: ItemSummary }).item;
            if (item) onSelectItem(item);
          }}
          onPaneClick={() => setFocusedId(null)}
          nodesDraggable
          fitView
        >
          <Background
            color={isLight ? "#d4d4d8" : "#27272a"}
            gap={24}
          />
          <Controls />
          <MiniMap
            nodeColor={(n) => {
              if (n.id.startsWith("bg-")) return "transparent";
              const item = (n.data as { item?: ItemSummary }).item;
              return item
                ? nodeClusterMap.get(item.id)?.color ?? KIND_HEX[item.kind]
                : "#71717a";
            }}
            maskColor={
              isLight ? "rgba(250, 250, 249, 0.78)" : "rgba(9, 9, 11, 0.8)"
            }
            style={{
              background: isLight ? "#f4f4f2" : "#111114",
            }}
          />
        </ReactFlow>

        {/* Bottom-left Floating Hint OR Focused Node Inspector Card */}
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
