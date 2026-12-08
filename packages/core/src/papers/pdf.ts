import { extractText, getDocumentProxy, getMeta } from "unpdf";

export interface ExtractedPdfInfo {
  title: string;
  author?: string;
  text: string;
  totalPages: number;
  detectedDoi?: string;
  detectedArxivId?: string;
}

const PDF_DOI_REGEX = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/;
const PDF_ARXIV_REGEX = /arXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)/i;

function cleanPdfTitle(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function extractPdfInfo(
  buffer: Uint8Array,
  fileName: string,
): Promise<ExtractedPdfInfo> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  try {
    const [{ totalPages, text }, meta] = await Promise.all([
      extractText(pdf, { mergePages: true }),
      getMeta(pdf).catch(() => null),
    ]);

    const normalizedText = (text ?? "")
      .replace(/\r\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const firstChunk = normalizedText.slice(0, 3500);
    const arxivMatch = firstChunk.match(PDF_ARXIV_REGEX);
    const doiMatch = firstChunk.match(PDF_DOI_REGEX);

    const metaTitle = meta?.info?.Title?.trim();
    const metaAuthor = meta?.info?.Author?.trim();

    // Ignore useless auto-generated PDF metadata titles like "Microsoft Word - ..."
    const validMetaTitle =
      metaTitle &&
      metaTitle.length >= 4 &&
      !/^(untitled|microsoft word|latex|document)/i.test(metaTitle)
        ? metaTitle
        : undefined;

    const firstLine = normalizedText
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length >= 8 && l.length <= 180);

    const title = validMetaTitle || firstLine || cleanPdfTitle(fileName);

    return {
      title,
      author: metaAuthor || undefined,
      text: normalizedText.slice(0, 18000),
      totalPages,
      detectedDoi: doiMatch ? doiMatch[1].replace(/[.,;)]+$/, "") : undefined,
      detectedArxivId: arxivMatch ? arxivMatch[1] : undefined,
    };
  } finally {
    const closable = pdf as unknown as {
      cleanup?: () => Promise<void>;
      destroy?: () => Promise<void>;
    };
    if (typeof closable.destroy === "function") {
      await closable.destroy().catch(() => undefined);
    } else if (typeof closable.cleanup === "function") {
      await closable.cleanup().catch(() => undefined);
    }
  }
}
