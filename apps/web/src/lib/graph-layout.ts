import type { ItemRelation, ItemSummary, RelationType } from "../types";

export interface ClusterInfo {
  id: string;
  label: string;
  color: string;
  nodeIds: string[];
  isStandalone: boolean;
}

export interface PositionedNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  clusterId: string;
}

export const CLUSTER_PALETTE = [
  "#818cf8", // indigo
  "#34d399", // emerald
  "#fbbf24", // amber
  "#fb7185", // rose
  "#38bdf8", // sky
  "#c084fc", // violet
  "#2dd4bf", // teal
  "#fb923c", // orange
];

const STANDALONE_COLOR = "#71717a";

const RELATION_WEIGHTS: Record<RelationType, number> = {
  feeds_into: 3.0,
  uses: 2.6,
  implements: 2.6,
  wraps: 2.5,
  extends: 2.2,
  similar_to: 1.9,
  alternative_to: 1.9,
  explains: 1.6,
  reviews: 1.5,
  cites: 1.4,
  related_to: 1.0,
};

const STOP_TAGS = new Set([
  "github",
  "repo",
  "paper",
  "article",
  "video",
  "bookmark",
  "note",
  "ai",
  "open-source",
  "tool",
  "python",
  "local",
]);

function shortTitle(title: string): string {
  const parts = title.split("/");
  return parts.length === 2 ? parts[1] : title;
}

function buildClusterLabel(
  members: ItemSummary[],
  degreeMap: Map<string, number>,
): string {
  const tagCounts = new Map<string, number>();
  for (const m of members) {
    for (const raw of m.tags) {
      const t = raw.toLowerCase().trim();
      if (!t || STOP_TAGS.has(t)) continue;
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    }
  }

  const topTags = Array.from(tagCounts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 2)
    .map(([tag]) => tag);

  if (topTags.length >= 2) {
    return `${topTags[0]} · ${topTags[1]}`;
  }

  const hub = [...members].sort(
    (a, b) => (degreeMap.get(b.id) ?? 0) - (degreeMap.get(a.id) ?? 0),
  )[0];
  const hubName = hub ? shortTitle(hub.title) : "Cluster";

  if (topTags.length === 1) {
    return `${topTags[0]} (${hubName})`;
  }
  return hubName;
}

/**
 * Weighted Label Propagation community detection with clean standalone grouping.
 */
export function detectClusters(
  nodes: ItemSummary[],
  edges: ItemRelation[],
): {
  clusters: ClusterInfo[];
  nodeClusterMap: Map<string, ClusterInfo>;
  degreeMap: Map<string, number>;
} {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, Array<{ to: string; weight: number }>>();
  const degreeMap = new Map<string, number>();

  for (const n of nodes) {
    adj.set(n.id, []);
    degreeMap.set(n.id, 0);
  }

  for (const e of edges) {
    if (!nodeById.has(e.sourceItemId) || !nodeById.has(e.targetItemId)) continue;
    const w = RELATION_WEIGHTS[e.relationType] ?? 1.0;
    adj.get(e.sourceItemId)!.push({ to: e.targetItemId, weight: w });
    adj.get(e.targetItemId)!.push({ to: e.sourceItemId, weight: w });
    degreeMap.set(e.sourceItemId, (degreeMap.get(e.sourceItemId) ?? 0) + 1);
    degreeMap.set(e.targetItemId, (degreeMap.get(e.targetItemId) ?? 0) + 1);
  }

  const standaloneIds: string[] = [];
  const connectedIds: string[] = [];
  for (const n of nodes) {
    if ((degreeMap.get(n.id) ?? 0) === 0) standaloneIds.push(n.id);
    else connectedIds.push(n.id);
  }

  // Deterministic order: highest-degree hubs first to seed stable communities
  const ordered = [...connectedIds].sort(
    (a, b) => (degreeMap.get(b) ?? 0) - (degreeMap.get(a) ?? 0) || a.localeCompare(b),
  );

  const label = new Map<string, string>();
  for (const id of ordered) label.set(id, id);

  for (let iter = 0; iter < 24; iter++) {
    let changed = false;
    for (const id of ordered) {
      const neighbors = adj.get(id) ?? [];
      if (neighbors.length === 0) continue;

      const scores = new Map<string, number>();
      // Mild self-bias prevents oscillation and keeps cohesive sub-communities
      const curLabel = label.get(id)!;
      scores.set(curLabel, 0.45);

      for (const nb of neighbors) {
        const nbLabel = label.get(nb.to)!;
        // Slightly penalize mega-hub absorption so distinct functional clusters emerge
        const nbDeg = degreeMap.get(nb.to) ?? 1;
        const normalizedWeight = nb.weight / Math.sqrt(Math.max(1, nbDeg * 0.65));
        scores.set(nbLabel, (scores.get(nbLabel) ?? 0) + normalizedWeight);
      }

      let bestLabel = curLabel;
      let bestScore = -1;
      for (const [cand, sc] of scores.entries()) {
        if (sc > bestScore + 1e-6) {
          bestScore = sc;
          bestLabel = cand;
        }
      }
      if (bestLabel !== curLabel) {
        label.set(id, bestLabel);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Group by converged label
  const grouped = new Map<string, string[]>();
  for (const id of ordered) {
    const l = label.get(id)!;
    const list = grouped.get(l) ?? [];
    list.push(id);
    grouped.set(l, list);
  }

  // Merge singletons into their strongest neighbor's cluster
  for (const [l, members] of Array.from(grouped.entries())) {
    if (members.length === 1) {
      const id = members[0];
      const bestNb = [...(adj.get(id) ?? [])].sort((a, b) => b.weight - a.weight)[0];
      if (bestNb) {
        const targetLabel = label.get(bestNb.to)!;
        if (targetLabel !== l && grouped.has(targetLabel)) {
          grouped.get(targetLabel)!.push(id);
          label.set(id, targetLabel);
          grouped.delete(l);
        }
      }
    }
  }

  const sortedGroups = Array.from(grouped.values()).sort(
    (a, b) => b.length - a.length,
  );

  const clusters: ClusterInfo[] = sortedGroups.map((ids, idx) => {
    const members = ids
      .map((id) => nodeById.get(id))
      .filter((x): x is ItemSummary => Boolean(x));
    return {
      id: `cluster-${idx + 1}`,
      label: buildClusterLabel(members, degreeMap),
      color: CLUSTER_PALETTE[idx % CLUSTER_PALETTE.length],
      nodeIds: ids,
      isStandalone: false,
    };
  });

  if (standaloneIds.length > 0) {
    clusters.push({
      id: "cluster-standalone",
      label: "미연결",
      color: STANDALONE_COLOR,
      nodeIds: standaloneIds,
      isStandalone: true,
    });
  }

  const nodeClusterMap = new Map<string, ClusterInfo>();
  for (const c of clusters) {
    for (const id of c.nodeIds) {
      nodeClusterMap.set(id, c);
    }
  }

  return { clusters, nodeClusterMap, degreeMap };
}

export interface ClusterTarget {
  x: number;
  y: number;
}

export function computeClusterCentroids(
  clusters: ClusterInfo[],
): Map<string, ClusterTarget> {
  const map = new Map<string, ClusterTarget>();
  const mainClusters = clusters.filter((c) => !c.isStandalone);
  const count = mainClusters.length;
  const ringRadius = Math.max(380, count * 175);

  mainClusters.forEach((c, idx) => {
    if (count === 1) {
      map.set(c.id, { x: 0, y: 0 });
    } else {
      const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
      map.set(c.id, {
        x: Math.cos(angle) * ringRadius,
        y: Math.sin(angle) * ringRadius * 0.82,
      });
    }
  });

  const standalone = clusters.find((c) => c.isStandalone);
  if (standalone) {
    map.set(standalone.id, {
      x: 0,
      y: count === 0 ? 0 : ringRadius * 0.82 + 420,
    });
  }

  return map;
}

/**
 * Single simulation tick used both for initial warmup and live drag physics.
 */
export function stepForceSimulation(
  bodies: PositionedNode[],
  edges: ItemRelation[],
  centroids: Map<string, ClusterTarget>,
  options: {
    pinnedId?: string | null;
    alpha?: number;
  } = {},
): number {
  const alpha = options.alpha ?? 0.35;
  const byId = new Map(bodies.map((b) => [b.id, b]));
  const CARD_W = 268;
  const CARD_H = 112;

  // 1. Repulsion + rectangular non-overlap collision
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
        dx = ((i + 1) % 3 - 1) * 2 + 1;
        dy = ((j + 1) % 3 - 1) * 2 + 1;
      }

      const distSq = dx * dx + dy * dy;
      const dist = Math.sqrt(distSq);

      // Inverse-square charge repulsion
      const sameCluster = a.clusterId === b.clusterId;
      const repulseStrength = sameCluster ? 42000 : 88000;
      const force = Math.min(repulseStrength / Math.max(distSq, 2500), 14) * alpha;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      a.vx -= fx;
      a.vy -= fy;
      b.vx += fx;
      b.vy += fy;

      // Soft rectangle collision avoidance so cards never overlap
      const overlapX = CARD_W + 26 - Math.abs(dx);
      const overlapY = CARD_H + 24 - Math.abs(dy);
      if (overlapX > 0 && overlapY > 0) {
        if (overlapX < overlapY) {
          const push = overlapX * 0.28 * alpha * (dx >= 0 ? 1 : -1);
          a.vx -= push;
          b.vx += push;
        } else {
          const push = overlapY * 0.28 * alpha * (dy >= 0 ? 1 : -1);
          a.vy -= push;
          b.vy += push;
        }
      }
    }
  }

  // 2. Spring attraction along edges
  for (const e of edges) {
    const a = byId.get(e.sourceItemId);
    const b = byId.get(e.targetItemId);
    if (!a || !b) continue;

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const sameCluster = a.clusterId === b.clusterId;
    const idealLen = sameCluster ? 275 : 420;
    const stiffness = sameCluster ? 0.045 : 0.018;
    const stretch = (dist - idealLen) * stiffness * alpha;

    const fx = (dx / dist) * stretch;
    const fy = (dy / dist) * stretch;

    a.vx += fx;
    a.vy += fy;
    b.vx -= fx;
    b.vy -= fy;
  }

  // 3. Gentle gravity toward each node's cluster centroid
  for (const body of bodies) {
    const target = centroids.get(body.clusterId) ?? { x: 0, y: 0 };
    const strength = body.clusterId === "cluster-standalone" ? 0.05 : 0.032;
    body.vx += (target.x - body.x) * strength * alpha;
    body.vy += (target.y - body.y) * strength * alpha;
  }

  // 4. Integrate velocity with damping
  let totalEnergy = 0;
  for (const body of bodies) {
    if (body.id === options.pinnedId) {
      body.vx = 0;
      body.vy = 0;
      continue;
    }
    body.vx *= 0.78;
    body.vy *= 0.78;
    const maxSpeed = 36;
    const speed = Math.sqrt(body.vx * body.vx + body.vy * body.vy);
    if (speed > maxSpeed) {
      body.vx = (body.vx / speed) * maxSpeed;
      body.vy = (body.vy / speed) * maxSpeed;
    }
    body.x += body.vx;
    body.y += body.vy;
    totalEnergy += speed;
  }

  return totalEnergy;
}

export function buildClusterForceLayout(
  nodes: ItemSummary[],
  edges: ItemRelation[],
  clusters: ClusterInfo[],
  nodeClusterMap: Map<string, ClusterInfo>,
): {
  bodies: PositionedNode[];
  centroids: Map<string, ClusterTarget>;
} {
  const centroids = computeClusterCentroids(clusters);
  const indexInCluster = new Map<string, number>();

  const bodies: PositionedNode[] = nodes.map((n) => {
    const cluster = nodeClusterMap.get(n.id);
    const clusterId = cluster?.id ?? "cluster-standalone";
    const center = centroids.get(clusterId) ?? { x: 0, y: 0 };
    const idx = indexInCluster.get(clusterId) ?? 0;
    indexInCluster.set(clusterId, idx + 1);

    const angle = idx * 2.3999632; // golden angle spiral for clean initial spread
    const radius = 90 + Math.sqrt(idx) * 115;

    return {
      id: n.id,
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius * 0.75,
      vx: 0,
      vy: 0,
      clusterId,
    };
  });

  // Warmup simulation to a calm, collision-free cluster layout
  for (let i = 0; i < 160; i++) {
    const alpha = Math.max(0.08, 0.7 * (1 - i / 170));
    stepForceSimulation(bodies, edges, centroids, { alpha });
  }

  return { bodies, centroids };
}

/**
 * Left-to-right topological pipeline layout (feeds_into / uses / implements).
 */
export function buildPipelineHierarchyLayout(
  nodes: ItemSummary[],
  edges: ItemRelation[],
  nodeClusterMap: Map<string, ClusterInfo>,
): PositionedNode[] {
  const directedTypes = new Set<RelationType>([
    "feeds_into",
    "uses",
    "implements",
    "wraps",
    "extends",
  ]);
  const incoming = new Map<string, string[]>();
  for (const n of nodes) incoming.set(n.id, []);

  for (const e of edges) {
    if (directedTypes.has(e.relationType) && incoming.has(e.targetItemId)) {
      incoming.get(e.targetItemId)!.push(e.sourceItemId);
    }
  }

  const depth = new Map<string, number>();
  const computeDepth = (id: string, visiting = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const parents = incoming.get(id) ?? [];
    const d =
      parents.length === 0
        ? 0
        : Math.max(...parents.map((p) => computeDepth(p, visiting) + 1));
    visiting.delete(id);
    depth.set(id, d);
    return d;
  };

  for (const n of nodes) computeDepth(n.id);

  const columns = new Map<number, ItemSummary[]>();
  for (const n of nodes) {
    const col = depth.get(n.id) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(n);
    columns.set(col, list);
  }

  const bodies: PositionedNode[] = [];
  for (const [col, colNodes] of Array.from(columns.entries()).sort(
    (a, b) => a[0] - b[0],
  )) {
    colNodes.sort((a, b) => {
      const ca = nodeClusterMap.get(a.id)?.id ?? "";
      const cb = nodeClusterMap.get(b.id)?.id ?? "";
      return ca.localeCompare(cb) || a.title.localeCompare(b.title);
    });
    const startY = -((colNodes.length - 1) * 150) / 2;
    colNodes.forEach((n, rowIdx) => {
      bodies.push({
        id: n.id,
        x: col * 360,
        y: startY + rowIdx * 150,
        vx: 0,
        vy: 0,
        clusterId: nodeClusterMap.get(n.id)?.id ?? "cluster-standalone",
      });
    });
  }

  return bodies;
}
