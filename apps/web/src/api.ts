import type {
  GraphData,
  HealthInfo,
  ItemDetail,
  ItemKind,
  ItemStatus,
  ItemSummary,
  MaskedRuntimeSettings,
  PipelineSuggestion,
  ProviderTestResult,
  ReindexResult,
  RelationType,
  RuntimeSettingsPatch,
  SearchResult,
} from "./types";

const TOKEN_STORAGE_KEY = "weft_api_token";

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

  getSettings: () =>
    apiFetch<{ settings: MaskedRuntimeSettings }>("/api/settings"),

  updateSettings: (patch: RuntimeSettingsPatch) =>
    apiFetch<{ settings: MaskedRuntimeSettings }>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  testEmbedding: (override?: RuntimeSettingsPatch) =>
    apiFetch<ProviderTestResult>("/api/settings/test-embedding", {
      method: "POST",
      body: JSON.stringify(override ?? {}),
    }),

  testRerank: (override?: RuntimeSettingsPatch) =>
    apiFetch<ProviderTestResult>("/api/settings/test-rerank", {
      method: "POST",
      body: JSON.stringify(override ?? {}),
    }),

  testLlm: (override?: RuntimeSettingsPatch) =>
    apiFetch<ProviderTestResult>("/api/settings/test-llm", {
      method: "POST",
      body: JSON.stringify(override ?? {}),
    }),

  reindexAll: () =>
    apiFetch<ReindexResult>("/api/settings/reindex", {
      method: "POST",
    }),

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
    tags?: string[];
  }) =>
    apiFetch<{ item: ItemDetail; backgroundEnrichQueued?: boolean }>(
      "/api/items/inbox",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  importBibtex: (payload: {
    bibtex: string;
    whyInteresting?: string;
    tags?: string[];
  }) =>
    apiFetch<{
      parsed: number;
      imported: ItemDetail[];
      errors: Array<{ key: string; error: string }>;
      backgroundEnrichQueued?: boolean;
    }>("/api/items/bibtex", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  uploadPdf: async (payload: {
    file: File;
    title?: string;
    whyInteresting?: string;
    tags?: string;
  }): Promise<{ item: ItemDetail; backgroundEnrichQueued?: boolean }> => {
    const form = new FormData();
    form.append("file", payload.file);
    if (payload.title) form.append("title", payload.title);
    if (payload.whyInteresting)
      form.append("whyInteresting", payload.whyInteresting);
    if (payload.tags) form.append("tags", payload.tags);

    const token = getSavedToken();
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);

    const res = await fetch("/api/items/pdf", {
      method: "POST",
      headers,
      body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error ?? `Upload failed (${res.status})`);
    }
    return (await res.json()) as {
      item: ItemDetail;
      backgroundEnrichQueued?: boolean;
    };
  },

  enrichItem: (id: string) =>
    apiFetch<{
      item: ItemDetail;
      linkedRelations: number;
      provider: string;
      model: string;
    }>(`/api/items/${encodeURIComponent(id)}/enrich`, {
      method: "POST",
    }),

  enrichInboxBatch: (limit = 10) =>
    apiFetch<{
      total: number;
      enriched: number;
      failed: number;
      errors: Array<{ title: string; error: string }>;
    }>("/api/items/inbox/enrich", {
      method: "POST",
      body: JSON.stringify({ limit }),
    }),

  getItemBibtex: (id: string) =>
    apiFetch<{ bibtex: string }>(
      `/api/items/${encodeURIComponent(id)}/bibtex`,
    ),

  openPdfFile: async (fileId: string): Promise<void> => {
    const token = getSavedToken();
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
      headers,
    });
    if (!res.ok) {
      throw new Error(`PDF 열기 실패 (${res.status})`);
    }
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  },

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
        topK: 20,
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
