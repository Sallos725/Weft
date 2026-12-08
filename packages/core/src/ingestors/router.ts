import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { GitHubFetcher, parseGitHubUrl } from "../github/fetcher.js";
import type { IngestedSnapshot, ItemKind } from "../types.js";

const OWNER_REPO_SLUG = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ARXIV_ID_REGEX = /(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+\/\d{7})/i;
const RAW_DOI_REGEX = /^(?:doi:\s*)?(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)$/i;

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "ref",
  "s",
  "t",
]);

function truncateText(text: string, maxChars: number): string {
  const cleaned = text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars)}\n...[truncated]`;
}

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function reconstructOpenAlexAbstract(
  inverted: Record<string, number[]> | null | undefined,
): string {
  if (!inverted) return "";
  const pairs: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(inverted)) {
    for (const pos of positions) {
      pairs.push([pos, word]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  return pairs.map((p) => p[1]).join(" ");
}

export function normalizeWebUrl(raw: string): string {
  const trimmed = raw.trim();
  const withProto =
    trimmed.startsWith("http://") || trimmed.startsWith("https://")
      ? trimmed
      : `https://${trimmed}`;
  const parsed = new URL(withProto);
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.hash = "";
  const normalized = parsed.toString();
  return normalized.endsWith("/") && parsed.pathname !== "/"
    ? normalized.slice(0, -1)
    : normalized;
}

export function extractDoi(input: string): string | null {
  const trimmed = input.trim();
  const rawMatch = trimmed.match(RAW_DOI_REGEX);
  if (rawMatch) return rawMatch[1].replace(/[.,;)]+$/, "");

  try {
    const parsed = new URL(
      trimmed.startsWith("http") ? trimmed : `https://${trimmed}`,
    );
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "doi.org" || host === "dx.doi.org") {
      const path = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
      const m = path.match(/^(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/i);
      return m ? m[1].replace(/[.,;)]+$/, "") : null;
    }
    if (host === "dl.acm.org" && parsed.pathname.startsWith("/doi/")) {
      const m = parsed.pathname.match(/(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/i);
      return m ? m[1] : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractArxivId(input: string): string | null {
  const trimmed = input.trim();
  const bareMatch = trimmed.match(/^arxiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)$/i);
  if (bareMatch) return bareMatch[1];

  try {
    const parsed = new URL(
      trimmed.startsWith("http") ? trimmed : `https://${trimmed}`,
    );
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "arxiv.org") {
      const path = parsed.pathname
        .replace(/^\/(abs|pdf|html)\//, "")
        .replace(/\.pdf$/i, "");
      const match = path.match(ARXIV_ID_REGEX);
      return match ? match[1] : null;
    }
    if (host === "huggingface.co" && parsed.pathname.startsWith("/papers/")) {
      const seg = parsed.pathname.replace(/^\/papers\//, "").split("/")[0];
      const match = seg.match(ARXIV_ID_REGEX);
      return match ? match[1] : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractOpenReviewId(input: string): string | null {
  try {
    const parsed = new URL(
      input.startsWith("http") ? input : `https://${input}`,
    );
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "openreview.net") return null;
    return parsed.searchParams.get("id");
  } catch {
    return null;
  }
}

export function extractSemanticScholarId(input: string): string | null {
  try {
    const parsed = new URL(
      input.startsWith("http") ? input : `https://${input}`,
    );
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "semanticscholar.org") return null;
    const match = parsed.pathname.match(/\/paper\/(?:[^/]+\/)?([0-9a-f]{40})/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function extractYouTubeId(input: string): string | null {
  try {
    const parsed = new URL(
      input.startsWith("http") ? input : `https://${input}`,
    );
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") {
      return parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    }
    if (host === "youtube.com" || host === "m.youtube.com") {
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v");
      }
      const segs = parsed.pathname.split("/").filter(Boolean);
      if (segs[0] === "shorts" || segs[0] === "embed" || segs[0] === "live") {
        return segs[1] ?? null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface ClassifiedUrl {
  kind: ItemKind;
  canonicalKey: string;
  canonicalUrl: string;
  arxivId?: string;
  doi?: string;
  openReviewId?: string;
  semanticScholarId?: string;
  youtubeId?: string;
  githubFullName?: string;
}

export function classifyUrl(input: string): ClassifiedUrl {
  const trimmed = input.trim();

  // Check DOI before owner/repo slug because DOIs contain slashes (10.xxxx/yyyy)
  const doi = extractDoi(trimmed);
  if (doi) {
    return {
      kind: "paper",
      canonicalKey: `doi:${doi.toLowerCase()}`,
      canonicalUrl: `https://doi.org/${doi}`,
      doi,
    };
  }

  const arxivDirect = extractArxivId(trimmed);
  if (arxivDirect) {
    return {
      kind: "paper",
      canonicalKey: `arxiv:${arxivDirect.toLowerCase()}`,
      canonicalUrl: `https://arxiv.org/abs/${arxivDirect}`,
      arxivId: arxivDirect,
    };
  }

  if (OWNER_REPO_SLUG.test(trimmed)) {
    const gh = parseGitHubUrl(trimmed);
    return {
      kind: "github_repo",
      canonicalKey: `github:${gh.fullName.toLowerCase()}`,
      canonicalUrl: gh.canonicalUrl,
      githubFullName: gh.fullName,
    };
  }

  const normalized = normalizeWebUrl(trimmed);
  const parsed = new URL(normalized);
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");

  if (host === "github.com") {
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length >= 2) {
      const gh = parseGitHubUrl(normalized);
      return {
        kind: "github_repo",
        canonicalKey: `github:${gh.fullName.toLowerCase()}`,
        canonicalUrl: gh.canonicalUrl,
        githubFullName: gh.fullName,
      };
    }
  }

  const openReviewId = extractOpenReviewId(normalized);
  if (openReviewId) {
    return {
      kind: "paper",
      canonicalKey: `openreview:${openReviewId}`,
      canonicalUrl: `https://openreview.net/forum?id=${encodeURIComponent(openReviewId)}`,
      openReviewId,
    };
  }

  const semanticScholarId = extractSemanticScholarId(normalized);
  if (semanticScholarId) {
    return {
      kind: "paper",
      canonicalKey: `s2:${semanticScholarId.toLowerCase()}`,
      canonicalUrl: normalized,
      semanticScholarId,
    };
  }

  const youtubeId = extractYouTubeId(normalized);
  if (youtubeId) {
    return {
      kind: "video",
      canonicalKey: `youtube:${youtubeId}`,
      canonicalUrl: `https://www.youtube.com/watch?v=${youtubeId}`,
      youtubeId,
    };
  }

  return {
    kind: "article",
    canonicalKey: normalized,
    canonicalUrl: normalized,
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export interface UrlIngestorOptions {
  githubToken?: string;
  webReaderFallbackUrl?: string;
  webReaderApiKey?: string;
}

export class UrlIngestorRouter {
  private readonly github: GitHubFetcher;
  private readonly webReaderFallbackUrl?: string;
  private readonly webReaderApiKey?: string;

  constructor(options: UrlIngestorOptions = {}) {
    this.github = new GitHubFetcher(options.githubToken);
    this.webReaderFallbackUrl =
      options.webReaderFallbackUrl?.trim() || undefined;
    this.webReaderApiKey = options.webReaderApiKey?.trim() || undefined;
  }

  async ingest(urlOrSlug: string): Promise<IngestedSnapshot> {
    const classified = classifyUrl(urlOrSlug);

    if (classified.kind === "github_repo") {
      return this.ingestGitHub(classified);
    }
    if (classified.arxivId) {
      return this.ingestArxiv(classified);
    }
    if (classified.doi) {
      return this.ingestDoi(classified);
    }
    if (classified.openReviewId) {
      return this.ingestOpenReview(classified);
    }
    if (classified.semanticScholarId) {
      return this.ingestSemanticScholar(classified);
    }
    if (classified.kind === "video") {
      return this.ingestYouTube(classified);
    }
    return this.ingestWebPage(classified);
  }

  private async ingestGitHub(
    classified: ClassifiedUrl,
  ): Promise<IngestedSnapshot> {
    const snap = await this.github.fetchSnapshot(classified.canonicalUrl);
    return {
      canonicalKey: `github:${snap.fullName.toLowerCase()}`,
      kind: "github_repo",
      title: snap.fullName,
      url: snap.url,
      description: snap.description,
      contentSnapshot: snap.readmeExcerpt,
      suggestedTags: snap.topics.slice(0, 8),
      metadata: {
        fullName: snap.fullName,
        stars: snap.stars,
        forks: snap.forks,
        language: snap.language,
        topics: snap.topics,
        license: snap.license,
        latestRelease: snap.latestRelease,
        pushedAt: snap.pushedAt,
        topLevelFiles: snap.topLevelFiles,
        manifestSnippets: snap.manifestSnippets,
        extractedVia: "github-api",
      },
    };
  }

  private async ingestArxiv(
    classified: ClassifiedUrl,
  ): Promise<IngestedSnapshot> {
    const arxivId = classified.arxivId!;
    const res = await fetch(
      `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`,
      {
        headers: { "User-Agent": "weft/0.2.0" },
        signal: AbortSignal.timeout(12000),
      },
    );

    if (!res.ok) {
      throw new Error(`arXiv API error (${res.status}) for ${arxivId}`);
    }

    const xml = await res.text();
    const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/);
    const entry = entryMatch ? entryMatch[1] : xml;

    const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
    const summaryMatch = entry.match(/<summary>([\s\S]*?)<\/summary>/);
    const publishedMatch = entry.match(/<published>([\s\S]*?)<\/published>/);
    const doiMatch = entry.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/);
    const authors = Array.from(
      entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g),
    ).map((m) => decodeXmlEntities(m[1]));
    const categories = Array.from(
      entry.matchAll(/<category[^>]+term="([^"]+)"/g),
    ).map((m) => m[1]);

    const title = titleMatch
      ? decodeXmlEntities(titleMatch[1])
      : `arXiv:${arxivId}`;
    const abstract = summaryMatch ? decodeXmlEntities(summaryMatch[1]) : "";
    const publishedAt = publishedMatch ? publishedMatch[1].trim() : undefined;
    const year = publishedAt
      ? Number.parseInt(publishedAt.slice(0, 4), 10) || undefined
      : undefined;
    const doi = doiMatch ? decodeXmlEntities(doiMatch[1]) : undefined;
    const pdfUrl = `https://arxiv.org/pdf/${arxivId}.pdf`;

    return {
      canonicalKey: classified.canonicalKey,
      kind: "paper",
      title,
      url: classified.canonicalUrl,
      description: abstract.slice(0, 400),
      contentSnapshot: truncateText(
        [
          `Title: ${title}`,
          authors.length > 0 ? `Authors: ${authors.join(", ")}` : "",
          publishedAt ? `Published: ${publishedAt}` : "",
          doi ? `DOI: ${doi}` : "",
          abstract ? `\nAbstract:\n${abstract}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        10000,
      ),
      suggestedTags: ["paper", ...categories.slice(0, 5)],
      metadata: {
        arxivId,
        doi,
        authors,
        pdfUrl,
        publishedAt,
        year,
        siteName: "arXiv",
        extractedVia: "arxiv-api",
      },
    };
  }

  private async ingestDoi(classified: ClassifiedUrl): Promise<IngestedSnapshot> {
    const doi = classified.doi!;

    const [crossrefRes, openAlexRes] = await Promise.all([
      fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
        headers: { "User-Agent": "weft/0.2.0 (mailto:weft@localhost)" },
        signal: AbortSignal.timeout(12000),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(
        `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`,
        {
          headers: { "User-Agent": "weft/0.2.0" },
          signal: AbortSignal.timeout(12000),
        },
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    const cr = (
      crossrefRes as {
        message?: {
          title?: string[];
          author?: Array<{ given?: string; family?: string; name?: string }>;
          "container-title"?: string[];
          abstract?: string;
          published?: { "date-parts"?: number[][] };
          "is-referenced-by-count"?: number;
          URL?: string;
        };
      } | null
    )?.message;

    const oa = openAlexRes as {
      title?: string;
      publication_year?: number;
      cited_by_count?: number;
      abstract_inverted_index?: Record<string, number[]>;
      authorships?: Array<{ author?: { display_name?: string } }>;
      primary_location?: {
        source?: { display_name?: string };
        pdf_url?: string | null;
      };
      open_access?: { oa_url?: string | null };
      concepts?: Array<{ display_name?: string }>;
    } | null;

    if (!cr && !oa) {
      throw new Error(`DOI를 조회할 수 없습니다: ${doi}`);
    }

    const title =
      cr?.title?.[0]?.trim() || oa?.title?.trim() || `DOI:${doi}`;

    const crAuthors =
      cr?.author
        ?.map((a) =>
          a.name ? a.name : [a.given, a.family].filter(Boolean).join(" "),
        )
        .filter(Boolean) ?? [];
    const oaAuthors =
      oa?.authorships
        ?.map((a) => a.author?.display_name)
        .filter((x): x is string => Boolean(x)) ?? [];
    const authors = crAuthors.length > 0 ? crAuthors : oaAuthors;

    const venue =
      cr?.["container-title"]?.[0]?.trim() ||
      oa?.primary_location?.source?.display_name?.trim() ||
      undefined;

    const year =
      cr?.published?.["date-parts"]?.[0]?.[0] ?? oa?.publication_year ?? undefined;

    const citationCount =
      oa?.cited_by_count ?? cr?.["is-referenced-by-count"] ?? undefined;

    const crAbstract = cr?.abstract ? stripHtmlTags(cr.abstract) : "";
    const oaAbstract = reconstructOpenAlexAbstract(oa?.abstract_inverted_index);
    const abstract = crAbstract.length >= oaAbstract.length ? crAbstract : oaAbstract;

    const pdfUrl =
      oa?.primary_location?.pdf_url || oa?.open_access?.oa_url || undefined;

    const concepts =
      oa?.concepts
        ?.slice(0, 4)
        .map((c) => c.display_name?.toLowerCase().replace(/\s+/g, "-"))
        .filter((x): x is string => Boolean(x)) ?? [];

    return {
      canonicalKey: classified.canonicalKey,
      kind: "paper",
      title,
      url: cr?.URL || classified.canonicalUrl,
      description: abstract.slice(0, 400) || (venue ? `${venue}${year ? ` (${year})` : ""}` : ""),
      contentSnapshot: truncateText(
        [
          `Title: ${title}`,
          authors.length > 0 ? `Authors: ${authors.join(", ")}` : "",
          venue ? `Venue: ${venue}` : "",
          year ? `Year: ${year}` : "",
          `DOI: ${doi}`,
          citationCount !== undefined ? `Citations: ${citationCount}` : "",
          abstract ? `\nAbstract:\n${abstract}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        10000,
      ),
      suggestedTags: ["paper", ...concepts],
      metadata: {
        doi,
        authors,
        venue,
        year,
        citationCount,
        pdfUrl,
        siteName: venue || "DOI",
        extractedVia: cr && oa ? "crossref+openalex" : cr ? "crossref" : "openalex",
      },
    };
  }

  private async ingestOpenReview(
    classified: ClassifiedUrl,
  ): Promise<IngestedSnapshot> {
    const id = classified.openReviewId!;
    const endpoints = [
      `https://api2.openreview.net/notes?id=${encodeURIComponent(id)}`,
      `https://api.openreview.net/notes?id=${encodeURIComponent(id)}`,
    ];

    let note: {
      content?: Record<string, unknown>;
      cdate?: number;
    } | null = null;

    for (const url of endpoints) {
      const data = await fetch(url, {
        headers: { "User-Agent": "weft/0.2.0" },
        signal: AbortSignal.timeout(12000),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      const notes = (data as { notes?: Array<{ content?: Record<string, unknown>; cdate?: number }> } | null)?.notes;
      if (notes && notes.length > 0) {
        note = notes[0];
        break;
      }
    }

    if (!note?.content) {
      return this.ingestWebPage(classified);
    }

    const unwrap = (val: unknown): unknown =>
      val && typeof val === "object" && "value" in (val as Record<string, unknown>)
        ? (val as { value: unknown }).value
        : val;

    const title = String(unwrap(note.content.title) ?? `OpenReview:${id}`);
    const abstract = String(unwrap(note.content.abstract) ?? "");
    const rawAuthors = unwrap(note.content.authors);
    const authors = Array.isArray(rawAuthors) ? rawAuthors.map(String) : [];
    const venue = unwrap(note.content.venue)
      ? String(unwrap(note.content.venue))
      : undefined;
    const rawKeywords = unwrap(note.content.keywords);
    const keywords = Array.isArray(rawKeywords)
      ? rawKeywords.map((k) => String(k).toLowerCase()).slice(0, 5)
      : [];
    const year = note.cdate ? new Date(note.cdate).getFullYear() : undefined;
    const pdfUrl = `https://openreview.net/pdf?id=${encodeURIComponent(id)}`;

    return {
      canonicalKey: classified.canonicalKey,
      kind: "paper",
      title,
      url: classified.canonicalUrl,
      description: abstract.slice(0, 400),
      contentSnapshot: truncateText(
        [
          `Title: ${title}`,
          authors.length > 0 ? `Authors: ${authors.join(", ")}` : "",
          venue ? `Venue: ${venue}` : "",
          abstract ? `\nAbstract:\n${abstract}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        10000,
      ),
      suggestedTags: ["paper", "openreview", ...keywords],
      metadata: {
        openReviewId: id,
        authors,
        venue,
        year,
        pdfUrl,
        siteName: "OpenReview",
        extractedVia: "openreview-api",
      },
    };
  }

  private async ingestSemanticScholar(
    classified: ClassifiedUrl,
  ): Promise<IngestedSnapshot> {
    const id = classified.semanticScholarId!;
    const fields =
      "title,authors,year,venue,abstract,citationCount,externalIds,openAccessPdf,url";
    const res = await fetch(
      `https://api.semanticscholar.org/graph/v1/paper/${encodeURIComponent(id)}?fields=${fields}`,
      {
        headers: { "User-Agent": "weft/0.2.0" },
        signal: AbortSignal.timeout(12000),
      },
    );

    if (!res.ok) {
      return this.ingestWebPage(classified);
    }

    const data = (await res.json()) as {
      title?: string;
      authors?: Array<{ name?: string }>;
      year?: number;
      venue?: string;
      abstract?: string | null;
      citationCount?: number;
      externalIds?: { DOI?: string; ArXiv?: string };
      openAccessPdf?: { url?: string } | null;
      url?: string;
    };

    const title = data.title || `Paper:${id.slice(0, 8)}`;
    const authors = (data.authors ?? [])
      .map((a) => a.name)
      .filter((x): x is string => Boolean(x));
    const abstract = data.abstract ?? "";

    return {
      canonicalKey: data.externalIds?.DOI
        ? `doi:${data.externalIds.DOI.toLowerCase()}`
        : data.externalIds?.ArXiv
          ? `arxiv:${data.externalIds.ArXiv.toLowerCase()}`
          : classified.canonicalKey,
      kind: "paper",
      title,
      url: data.url || classified.canonicalUrl,
      description: abstract.slice(0, 400),
      contentSnapshot: truncateText(
        [
          `Title: ${title}`,
          authors.length > 0 ? `Authors: ${authors.join(", ")}` : "",
          data.venue ? `Venue: ${data.venue}` : "",
          data.year ? `Year: ${data.year}` : "",
          abstract ? `\nAbstract:\n${abstract}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        10000,
      ),
      suggestedTags: ["paper"],
      metadata: {
        semanticScholarId: id,
        doi: data.externalIds?.DOI,
        arxivId: data.externalIds?.ArXiv,
        authors,
        venue: data.venue || undefined,
        year: data.year,
        citationCount: data.citationCount,
        pdfUrl: data.openAccessPdf?.url,
        siteName: "Semantic Scholar",
        extractedVia: "semantic-scholar-api",
      },
    };
  }

  private async ingestYouTube(
    classified: ClassifiedUrl,
  ): Promise<IngestedSnapshot> {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(classified.canonicalUrl)}&format=json`;
    let title = `YouTube (${classified.youtubeId})`;
    let channelName: string | undefined;
    let imageUrl: string | undefined;

    try {
      const res = await fetch(oembedUrl, {
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        if (data.title) title = data.title;
        channelName = data.author_name;
        imageUrl = data.thumbnail_url;
      }
    } catch {
      // fallback to minimal metadata
    }

    let contentSnapshot = [
      `Video: ${title}`,
      channelName ? `Channel: ${channelName}` : "",
      `URL: ${classified.canonicalUrl}`,
    ]
      .filter(Boolean)
      .join("\n");

    let extractedVia = "youtube-oembed";

    if (this.webReaderFallbackUrl) {
      const readerText = await this.fetchViaReaderFallback(
        classified.canonicalUrl,
      );
      if (readerText) {
        contentSnapshot = truncateText(readerText, 10000);
        extractedVia = "youtube-oembed+reader";
      }
    }

    return {
      canonicalKey: classified.canonicalKey,
      kind: "video",
      title,
      url: classified.canonicalUrl,
      description: channelName ? `YouTube video by ${channelName}` : "",
      contentSnapshot,
      suggestedTags: ["video", "youtube"],
      metadata: {
        channelName,
        siteName: "YouTube",
        imageUrl,
        extractedVia,
      },
    };
  }

  private async fetchViaReaderFallback(url: string): Promise<string | null> {
    if (!this.webReaderFallbackUrl) return null;
    const prefix = this.webReaderFallbackUrl.endsWith("/")
      ? this.webReaderFallbackUrl
      : `${this.webReaderFallbackUrl}/`;
    const target = `${prefix}${url}`;

    try {
      const headers: Record<string, string> = {
        Accept: "text/plain, text/markdown;q=0.9, */*;q=0.8",
        "User-Agent": "weft/0.2.0",
      };
      if (this.webReaderApiKey) {
        headers.Authorization = `Bearer ${this.webReaderApiKey}`;
      }

      const res = await fetch(target, {
        headers,
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return null;
      const text = await res.text();
      return text.trim().length > 0 ? text.trim() : null;
    } catch {
      return null;
    }
  }

  private async ingestWebPage(
    classified: ClassifiedUrl,
  ): Promise<IngestedSnapshot> {
    const parsedUrl = new URL(classified.canonicalUrl);
    let title = parsedUrl.hostname;
    let description = "";
    let siteName = parsedUrl.hostname;
    let author: string | undefined;
    let imageUrl: string | undefined;
    let contentSnapshot = "";
    let extractedVia = "readability";

    try {
      const res = await fetch(classified.canonicalUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; WeftBot/0.2; +https://github.com)",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(12000),
      });

      if (res.ok) {
        const html = await res.text();
        const { document } = parseHTML(html);

        const getMeta = (selector: string): string | undefined => {
          const el = document.querySelector(selector);
          const content = el?.getAttribute("content")?.trim();
          return content || undefined;
        };

        const ogTitle = getMeta('meta[property="og:title"]');
        const ogDesc =
          getMeta('meta[property="og:description"]') ??
          getMeta('meta[name="description"]');
        const ogSite = getMeta('meta[property="og:site_name"]');
        const ogImage = getMeta('meta[property="og:image"]');
        const metaAuthor = getMeta('meta[name="author"]');

        const docTitle = document.querySelector("title")?.textContent?.trim();
        title = ogTitle || docTitle || title;
        description = ogDesc || "";
        siteName = ogSite || siteName;
        imageUrl = ogImage;
        author = metaAuthor;

        const reader = new Readability(document as unknown as Document);
        const article = reader.parse();
        if (article) {
          if (article.title) title = article.title.trim();
          if (article.byline && !author) author = article.byline.trim();
          if (article.excerpt && !description) {
            description = article.excerpt.trim();
          }
          if (article.textContent) {
            contentSnapshot = truncateText(article.textContent, 12000);
          }
        }
      }
    } catch {
      extractedVia = "fallback-only";
    }

    if (contentSnapshot.length < 200 && this.webReaderFallbackUrl) {
      const readerText = await this.fetchViaReaderFallback(
        classified.canonicalUrl,
      );
      if (readerText && readerText.length > contentSnapshot.length) {
        contentSnapshot = truncateText(readerText, 12000);
        extractedVia =
          extractedVia === "readability"
            ? "readability+reader-fallback"
            : "reader-fallback";

        if (title === parsedUrl.hostname) {
          const firstHeading = readerText.match(/^#\s+(.+)$/m);
          if (firstHeading) title = firstHeading[1].trim();
        }
      }
    }

    const kind: ItemKind =
      contentSnapshot.length >= 350 ? "article" : "bookmark";

    return {
      canonicalKey: classified.canonicalKey,
      kind,
      title,
      url: classified.canonicalUrl,
      description,
      contentSnapshot: contentSnapshot || description,
      suggestedTags: [kind],
      metadata: {
        siteName,
        author,
        imageUrl,
        extractedVia,
      },
    };
  }
}
