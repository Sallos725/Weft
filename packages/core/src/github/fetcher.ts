import type { GitHubRepoSnapshot } from "../types.js";

export interface ParsedGitHubRepo {
  owner: string;
  name: string;
  fullName: string;
  canonicalUrl: string;
}

const OWNER_REPO_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function parseGitHubUrl(input: string): ParsedGitHubRepo {
  const trimmed = input.trim();

  if (OWNER_REPO_REGEX.test(trimmed)) {
    const [owner, rawName] = trimmed.split("/");
    const name = rawName.replace(/\.git$/i, "");
    return {
      owner,
      name,
      fullName: `${owner}/${name}`,
      canonicalUrl: `https://github.com/${owner}/${name}`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(
      trimmed.startsWith("http://") || trimmed.startsWith("https://")
        ? trimmed
        : `https://${trimmed}`,
    );
  } catch {
    throw new Error(`Invalid GitHub repository URL or slug: "${input}"`);
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") {
    throw new Error(`Unsupported host "${parsed.hostname}". Expected github.com`);
  }

  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length < 2) {
    throw new Error(
      `GitHub URL must include owner and repository name: "${input}"`,
    );
  }

  const owner = segments[0];
  const name = segments[1].replace(/\.git$/i, "");
  return {
    owner,
    name,
    fullName: `${owner}/${name}`,
    canonicalUrl: `https://github.com/${owner}/${name}`,
  };
}

const MANIFEST_FILES = new Set([
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "Cargo.toml",
  "go.mod",
  "Dockerfile",
  "docker-compose.yml",
]);

interface GitHubRepoApiResponse {
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  language: string | null;
  topics?: string[];
  license?: { spdx_id?: string | null; name?: string | null } | null;
  default_branch?: string;
  pushed_at?: string | null;
}

interface GitHubContentResponse {
  content?: string;
  encoding?: string;
}

interface GitHubTreeItem {
  name: string;
  type: "file" | "dir" | string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
}

function decodeBase64Utf8(b64: string): string {
  return Buffer.from(b64.replace(/\n/g, ""), "base64").toString("utf8");
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n...[truncated]`;
}

export class GitHubFetcher {
  private readonly token?: string;

  constructor(token?: string) {
    this.token = token;
  }

  private headers(accept = "application/vnd.github+json"): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: accept,
      "User-Agent": "repo-subscriber/0.1.0",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    return headers;
  }

  private async fetchJson<T>(url: string): Promise<T | null> {
    const res = await fetch(url, { headers: this.headers() });
    if (res.status === 404 || res.status === 403) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`GitHub API error (${res.status}) for ${url}`);
    }
    return (await res.json()) as T;
  }

  async fetchSnapshot(urlOrSlug: string): Promise<GitHubRepoSnapshot> {
    const { owner, name, fullName, canonicalUrl } = parseGitHubUrl(urlOrSlug);
    const baseApi = `https://api.github.com/repos/${owner}/${name}`;

    const repoRes = await fetch(baseApi, { headers: this.headers() });
    if (!repoRes.ok) {
      const body = await repoRes.text().catch(() => "");
      throw new Error(
        `Failed to fetch GitHub repo ${fullName} (${repoRes.status}): ${body.slice(0, 200)}`,
      );
    }
    const repo = (await repoRes.json()) as GitHubRepoApiResponse;

    const [readmeData, rootContents, latestReleaseData] = await Promise.all([
      this.fetchJson<GitHubContentResponse>(`${baseApi}/readme`),
      this.fetchJson<GitHubTreeItem[]>(`${baseApi}/contents`),
      this.fetchJson<GitHubReleaseResponse>(`${baseApi}/releases/latest`),
    ]);

    let readmeExcerpt = "";
    if (readmeData?.content && readmeData.encoding === "base64") {
      readmeExcerpt = truncateText(decodeBase64Utf8(readmeData.content), 8000);
    }

    const topLevelFiles = Array.isArray(rootContents)
      ? rootContents
          .map((item) => (item.type === "dir" ? `${item.name}/` : item.name))
          .slice(0, 80)
      : [];

    const manifestTargets = Array.isArray(rootContents)
      ? rootContents
          .filter((item) => item.type === "file" && MANIFEST_FILES.has(item.name))
          .slice(0, 3)
      : [];

    const manifestEntries = await Promise.all(
      manifestTargets.map(async (item) => {
        const content = await this.fetchJson<GitHubContentResponse>(
          `${baseApi}/contents/${encodeURIComponent(item.name)}`,
        );
        if (content?.content && content.encoding === "base64") {
          return [
            item.name,
            truncateText(decodeBase64Utf8(content.content), 2000),
          ] as const;
        }
        return null;
      }),
    );

    const manifestSnippets: Record<string, string> = {};
    for (const entry of manifestEntries) {
      if (entry) {
        manifestSnippets[entry[0]] = entry[1];
      }
    }

    const licenseName =
      repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION"
        ? repo.license.spdx_id
        : repo.license?.name ?? null;

    return {
      fullName: repo.full_name || fullName,
      owner,
      name,
      url: repo.html_url || canonicalUrl,
      description: repo.description ?? "",
      stars: repo.stargazers_count ?? 0,
      forks: repo.forks_count ?? 0,
      language: repo.language ?? null,
      topics: repo.topics ?? [],
      license: licenseName,
      defaultBranch: repo.default_branch ?? "main",
      latestRelease:
        latestReleaseData?.tag_name ?? latestReleaseData?.name ?? null,
      pushedAt: repo.pushed_at ?? null,
      readmeExcerpt,
      topLevelFiles,
      manifestSnippets,
    };
  }
}
