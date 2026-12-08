import type {
  GraphData,
  HealthInfo,
  ItemDetail,
  ItemKind,
  ItemStatus,
  ItemSummary,
  PipelineSuggestion,
  RelationType,
  SearchResult,
} from "./types";

const TOKEN_STORAGE_KEY = "repo_subscriber_api_token";

export function getSavedToken(): string {
  return localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
}

export function setSavedToken(token: string): void {
  if (token.trim()) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getSavedToken();
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => apiFetch<HealthInfo>("/api/health"),

  listItems: (params?: {
    kind?: ItemKind | "";
    status?: ItemStatus | "";
    tag?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.kind) qs.set("kind", params.kind);
    if (params?.status) qs.set("status", params.status);
    if (params?.tag) qs.set("tag", params.tag);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items: ItemSummary[] }>(`/api/items${suffix}`);
  },

  listTags: () =>
    apiFetch<{ tags: Array<{ name: string; count: number }> }>("/api/tags"),

  addInbox: (payload: {
    url?: string;
    title?: string;
    kind?: ItemKind;
    whyInteresting?: string;
    notes?: string;
  }) =>
    apiFetch<{ item: ItemDetail }>("/api/items/inbox", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getItem: (id: string) =>
    apiFetch<{ item: ItemDetail }>(`/api/items/${encodeURIComponent(id)}`),

  updateItem: (
    id: string,
    patch: Partial<{
      kind: ItemKind;
      title: string;
      status: ItemStatus;
      summary: string;
      whyInteresting: string;
      integrationIdeas: string;
      notes: string;
      inputs: string[];
      outputs: string[];
      tags: string[];
      refreshSource: boolean;
    }>,
  ) =>
    apiFetch<{ item: ItemDetail }>(`/api/items/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteItem: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/items/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  search: (
    query: string,
    useRerank: boolean,
    filters?: { kind?: ItemKind | ""; status?: ItemStatus | "" },
  ) =>
    apiFetch<{ results: SearchResult[] }>("/api/search", {
      method: "POST",
      body: JSON.stringify({
        query,
        useRerank,
        kind: filters?.kind || undefined,
        status: filters?.status || undefined,
        topK: 15,
      }),
    }),

  getGraph: () => apiFetch<GraphData>("/api/graph"),

  createRelation: (payload: {
    source: string;
    target: string;
    relationType: RelationType;
    reason: string;
  }) =>
    apiFetch("/api/relations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteRelation: (id: string) =>
    apiFetch(`/api/relations/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  suggestPipeline: (goalOrItem: string) =>
    apiFetch<PipelineSuggestion>("/api/pipeline/suggest", {
      method: "POST",
      body: JSON.stringify({ goalOrItem }),
    }),
};
