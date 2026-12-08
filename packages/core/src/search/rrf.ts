import type { ItemKind, ItemSummary } from "../types.js";

export interface RankedList {
  channel: string;
  weight?: number;
  ids: string[];
}

export interface FusedCandidate {
  id: string;
  rrfScore: number;
  matchedChannels: string[];
}

/**
 * Reciprocal Rank Fusion (RRF): merges multiple ranked retrieval lists into one.
 */
export function fuseWithRrf(lists: RankedList[], k = 60): FusedCandidate[] {
  const scores = new Map<string, { score: number; channels: Set<string> }>();

  for (const list of lists) {
    const weight = list.weight ?? 1.0;
    list.ids.forEach((id, zeroBasedRank) => {
      const contribution = weight / (k + zeroBasedRank + 1);
      const existing = scores.get(id);
      if (existing) {
        existing.score += contribution;
        existing.channels.add(list.channel);
      } else {
        scores.set(id, {
          score: contribution,
          channels: new Set([list.channel]),
        });
      }
    });
  }

  return Array.from(scores.entries())
    .map(([id, data]) => ({
      id,
      rrfScore: data.score,
      matchedChannels: Array.from(data.channels),
    }))
    .sort((a, b) => b.rrfScore - a.rrfScore);
}

export interface ThreeChannelTexts {
  factText: string;
  contextText: string;
  ioText: string;
}

export function buildEmbeddingTexts(item: {
  kind: ItemKind;
  title: string;
  url: string | null;
  description: string;
  summary: string;
  keyFeatures: string[];
  techStack: string[];
  contentSnapshot: string;
  whyInteresting: string;
  integrationIdeas: string;
  notes: string;
  highlights?: string[];
  tags: string[];
  inputs: string[];
  outputs: string[];
}): ThreeChannelTexts {
  const factParts = [
    `[${item.kind}] ${item.title}`,
    item.description,
    item.summary,
    item.keyFeatures.length > 0 ? `Features: ${item.keyFeatures.join("; ")}` : "",
    item.techStack.length > 0 ? `Tech Stack: ${item.techStack.join(", ")}` : "",
    item.contentSnapshot.slice(0, 3000),
  ].filter(Boolean);

  const contextParts = [
    `[${item.kind}] ${item.title}`,
    item.whyInteresting ? `Why interesting: ${item.whyInteresting}` : "",
    item.integrationIdeas ? `Integration ideas: ${item.integrationIdeas}` : "",
    item.notes ? `Notes: ${item.notes}` : "",
    item.highlights && item.highlights.length > 0
      ? `Highlights: ${item.highlights.join(" | ")}`
      : "",
    item.tags.length > 0 ? `Tags: ${item.tags.join(", ")}` : "",
    item.summary,
  ].filter(Boolean);

  const ioParts = [
    item.title,
    item.inputs.length > 0 ? `Inputs: ${item.inputs.join(", ")}` : "",
    item.outputs.length > 0 ? `Outputs: ${item.outputs.join(", ")}` : "",
    item.summary,
    item.integrationIdeas,
  ].filter(Boolean);

  return {
    factText: factParts.join("\n"),
    contextText: contextParts.join("\n"),
    ioText: ioParts.join("\n"),
  };
}

export function serializeForRerank(item: ItemSummary): string {
  const lines = [
    `[${item.kind}] ${item.title}`,
    item.url ? `URL: ${item.url}` : "",
    item.summary ? `Summary: ${item.summary}` : `Description: ${item.description}`,
    item.inputs.length > 0 || item.outputs.length > 0
      ? `I/O Pipeline: [${item.inputs.join(", ") || "any"}] -> [${item.outputs.join(", ") || "any"}]`
      : "",
    item.whyInteresting ? `Why interesting: ${item.whyInteresting}` : "",
    item.integrationIdeas ? `Integration ideas: ${item.integrationIdeas}` : "",
    item.notes ? `Notes: ${item.notes.slice(0, 300)}` : "",
    item.keyFeatures.length > 0
      ? `Key features: ${item.keyFeatures.slice(0, 6).join("; ")}`
      : "",
    item.tags.length > 0 ? `Tags: ${item.tags.join(", ")}` : "",
    item.techStack.length > 0 ? `Tech stack: ${item.techStack.join(", ")}` : "",
  ].filter(Boolean);

  return lines.join("\n");
}
