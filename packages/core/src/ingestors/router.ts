import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { GitHubFetcher, parseGitHubUrl } from "../github/fetcher.js";
import type { IngestedSnapshot, ItemKind } from "../types.js";

const OWNER_REPO_SLUG = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ARXIV_ID_REGEX = /(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+\/\d{7})/i;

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

export function extractArxivId(input: string): string | null {
  try {
    const parsed = new URL(
      input.startsWith("http") ? input : `https://${input}`,
    );
    const host = parsed.hostname.toLowerCase();
    if (host !== "arxiv.org" && host !== "www.arxiv.org") return null;
    const path = parsed.pathname.replace(/^\/(abs|pdf|html)\//, "").replace(/\.pdf$/i, "");
    const match = path.match(ARXIV_ID_REGEX);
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
  youtubeId?: string;
  githubFullName?: string;
}

export function classifyUrl(input: string): ClassifiedUrl {
  const trimmed = input.trim();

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

  const arxivId = extractArxivId(normalized);
  if (arxivId) {
    return {
      kind: "paper",
      canonicalKey: `arxiv:${arxivId.toLowerCase()}`,
      canonicalUrl: `https://arxiv.org/abs/${arxivId}`,
      arxivId,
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
    this.webReaderFallbackUrl = options.webReaderFallbackUrl?.trim() || undefined;
    this.webReaderApiKey = options.webReaderApiKey?.trim() || undefined;
  }

  async ingest(urlOrSlug: string): Promise<IngestedSnapshot> {
    const classified = classifyUrl(urlOrSlug);

    switch (classified.kind) {
      case "github_repo":
        return this.ingestGitHub(classified);
      case "paper":
        return this.ingestArxiv(classified);
      case "video":
        return this.ingestYouTube(classified);
      default:
        return this.ingestWebPage(classified);
    }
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
        headers: { "User-Agent": "repo-subscriber/0.1.0" },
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
          abstract ? `\nAbstract:\n${abstract}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        10000,
      ),
      suggestedTags: ["paper", ...categories.slice(0, 5)],
      metadata: {
        arxivId,
        authors,
        pdfUrl,
        publishedAt,
        siteName: "arXiv",
        extractedVia: "arxiv-api",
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
        "User-Agent": "repo-subscriber/0.1.0",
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
            "Mozilla/5.0 (compatible; RepoSubscriberBot/0.1; +https://github.com)",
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

    // Optional Reader fallback (e.g. Jina Reader r.jina.ai or self-hosted proxy)
    // when direct HTML extraction fails or returns too little content (SPA/tweets).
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
