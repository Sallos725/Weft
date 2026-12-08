import type { ItemSummary } from "../types.js";

export interface ParsedBibtexEntry {
  entryType: string;
  citationKey: string;
  title: string;
  authors: string[];
  year?: number;
  venue?: string;
  doi?: string;
  arxivId?: string;
  url?: string;
  abstract?: string;
  raw: string;
  fields: Record<string, string>;
}

function cleanBibValue(raw: string): string {
  return raw
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/\\_/g, "_")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitBibAuthors(raw: string): string[] {
  return raw
    .split(/\s+and\s+/i)
    .map((a) => {
      const cleaned = cleanBibValue(a);
      if (cleaned.includes(",")) {
        const [last, first] = cleaned.split(",").map((p) => p.trim());
        return first ? `${first} ${last}` : last;
      }
      return cleaned;
    })
    .filter(Boolean);
}

/**
 * Lightweight, dependency-free BibTeX parser supporting single or multi-entry .bib strings
 * with nested braces ({...}) and quoted values ("...").
 */
export function parseBibtex(input: string): ParsedBibtexEntry[] {
  const entries: ParsedBibtexEntry[] = [];
  const len = input.length;
  let pos = 0;

  while (pos < len) {
    const atIdx = input.indexOf("@", pos);
    if (atIdx === -1) break;

    const headerMatch = input
      .slice(atIdx)
      .match(/^@([a-zA-Z]+)\s*[{(]\s*([^,\s]+)\s*,/);
    if (!headerMatch) {
      pos = atIdx + 1;
      continue;
    }

    const entryType = headerMatch[1].toLowerCase();
    const citationKey = headerMatch[2].trim();
    const openChar = input[atIdx + headerMatch[0].indexOf(headerMatch[1]) + headerMatch[1].length + (input.slice(atIdx + 1 + headerMatch[1].length).match(/^\s*/)?.[0].length ?? 0)];
    const closeChar = openChar === "(" ? ")" : "}";

    let cursor = atIdx + headerMatch[0].length;
    let depth = 1;
    let bodyEnd = len;

    for (let i = cursor; i < len; i++) {
      const ch = input[i];
      if (ch === openChar) depth++;
      else if (ch === closeChar) {
        depth--;
        if (depth === 0) {
          bodyEnd = i;
          break;
        }
      }
    }

    const rawEntry = input.slice(atIdx, Math.min(bodyEnd + 1, len)).trim();
    const body = input.slice(cursor, bodyEnd);
    pos = bodyEnd + 1;

    if (entryType === "comment" || entryType === "preamble" || entryType === "string") {
      continue;
    }

    const fields: Record<string, string> = {};
    let idx = 0;
    while (idx < body.length) {
      while (idx < body.length && /[\s,]/.test(body[idx])) idx++;
      if (idx >= body.length) break;

      const eqIdx = body.indexOf("=", idx);
      if (eqIdx === -1) break;

      const fieldName = body.slice(idx, eqIdx).trim().toLowerCase();
      idx = eqIdx + 1;
      while (idx < body.length && /\s/.test(body[idx])) idx++;
      if (idx >= body.length) break;

      let value = "";
      if (body[idx] === "{") {
        let braceDepth = 1;
        const start = idx + 1;
        idx++;
        while (idx < body.length && braceDepth > 0) {
          if (body[idx] === "{") braceDepth++;
          else if (body[idx] === "}") braceDepth--;
          idx++;
        }
        value = body.slice(start, idx - 1);
      } else if (body[idx] === '"') {
        const start = idx + 1;
        idx++;
        while (idx < body.length) {
          if (body[idx] === '"' && body[idx - 1] !== "\\") {
            idx++;
            break;
          }
          idx++;
        }
        value = body.slice(start, idx - 1);
      } else {
        const commaIdx = body.indexOf(",", idx);
        if (commaIdx === -1) {
          value = body.slice(idx);
          idx = body.length;
        } else {
          value = body.slice(idx, commaIdx);
          idx = commaIdx + 1;
        }
      }

      if (fieldName) {
        fields[fieldName] = value.trim();
      }
    }

    const title = cleanBibValue(fields.title ?? citationKey);
    const authors = fields.author ? splitBibAuthors(fields.author) : [];
    const yearNum = fields.year ? Number.parseInt(cleanBibValue(fields.year), 10) : NaN;
    const year = Number.isFinite(yearNum) ? yearNum : undefined;
    const venue = cleanBibValue(
      fields.booktitle || fields.journal || fields.publisher || "",
    ) || undefined;
    const doi = fields.doi
      ? cleanBibValue(fields.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
      : undefined;
    const eprint = fields.eprint ? cleanBibValue(fields.eprint) : undefined;
    const arxivId =
      eprint && /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(eprint)
        ? eprint
        : fields.url?.match(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5}(?:v\d+)?)/i)?.[1];
    const url = fields.url
      ? cleanBibValue(fields.url)
      : doi
        ? `https://doi.org/${doi}`
        : arxivId
          ? `https://arxiv.org/abs/${arxivId}`
          : undefined;
    const abstract = fields.abstract ? cleanBibValue(fields.abstract) : undefined;

    entries.push({
      entryType,
      citationKey,
      title,
      authors,
      year,
      venue,
      doi,
      arxivId,
      url,
      abstract,
      raw: rawEntry,
      fields,
    });
  }

  return entries;
}

function slugifyKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 16);
}

export function generateBibtex(item: ItemSummary): string {
  if (item.metadata.bibtex && item.metadata.bibtex.trim().startsWith("@")) {
    return item.metadata.bibtex.trim();
  }

  const authors = item.metadata.authors ?? (item.metadata.author ? [item.metadata.author] : []);
  const year =
    item.metadata.year ??
    (item.metadata.publishedAt
      ? Number.parseInt(item.metadata.publishedAt.slice(0, 4), 10)
      : new Date(item.createdAt).getFullYear());

  const firstAuthorLast = authors[0]
    ? slugifyKey(authors[0].split(/\s+/).pop() ?? "author")
    : slugifyKey(item.title.split(/[/:-\s]+/)[0] ?? "ref");
  const titleWord = slugifyKey(
    item.title.split(/\s+/).find((w) => w.length >= 4) ?? "item",
  );
  const citationKey = `${firstAuthorLast || "ref"}${Number.isFinite(year) ? year : ""}${titleWord}`;

  const entryType =
    item.kind === "paper"
      ? item.metadata.venue
        ? "inproceedings"
        : "article"
      : "misc";

  const lines: string[] = [`@${entryType}{${citationKey},`];
  lines.push(`  title = {${item.title}},`);
  if (authors.length > 0) {
    lines.push(`  author = {${authors.join(" and ")}},`);
  }
  if (Number.isFinite(year)) {
    lines.push(`  year = {${year}},`);
  }
  if (item.metadata.venue) {
    lines.push(
      `  ${entryType === "inproceedings" ? "booktitle" : "journal"} = {${item.metadata.venue}},`,
    );
  }
  if (item.metadata.doi) {
    lines.push(`  doi = {${item.metadata.doi}},`);
  }
  if (item.metadata.arxivId) {
    lines.push(`  eprint = {${item.metadata.arxivId}},`);
    lines.push(`  archivePrefix = {arXiv},`);
  }
  if (item.url) {
    lines.push(`  url = {${item.url}},`);
  }
  lines.push("}");

  return lines.join("\n");
}
