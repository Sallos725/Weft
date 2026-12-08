import {
  Bookmark,
  FileText,
  GitBranch,
  GraduationCap,
  PlayCircle,
  StickyNote,
} from "lucide-react";
import type { ItemKind } from "../types";

export const KIND_META: Record<
  ItemKind,
  { label: string; short: string; color: string }
> = {
  github_repo: { label: "GitHub", short: "Repo", color: "var(--kind-repo)" },
  paper: { label: "Paper", short: "Paper", color: "var(--kind-paper)" },
  article: { label: "Article", short: "Article", color: "var(--kind-article)" },
  video: { label: "Video", short: "Video", color: "var(--kind-video)" },
  bookmark: {
    label: "Bookmark",
    short: "Bookmark",
    color: "var(--kind-bookmark)",
  },
  note: { label: "Note", short: "Note", color: "var(--kind-note)" },
};

export function KindIcon({
  kind,
  size = 14,
}: {
  kind: ItemKind;
  size?: number;
}) {
  switch (kind) {
    case "github_repo":
      return <GitBranch size={size} />;
    case "paper":
      return <GraduationCap size={size} />;
    case "article":
      return <FileText size={size} />;
    case "video":
      return <PlayCircle size={size} />;
    case "bookmark":
      return <Bookmark size={size} />;
    case "note":
    default:
      return <StickyNote size={size} />;
  }
}
