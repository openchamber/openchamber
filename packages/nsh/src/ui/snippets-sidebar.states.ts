import type { Snippet } from "@/types/snippet";

export const SNIPPETS_ID = "snippets-sidebar";
export const SNIPPETS: readonly Snippet[] = [
  { name: "review", source: "global", description: "Summarize the important changes", filePath: "/settings/snippets/review.md", content: "Review these changes", aliases: ["new-snippet"] },
  { name: "cleanup", source: "project", filePath: "/work/.openchamber/snippets/cleanup.md", content: "Check the configuration.\n\nRemove unused settings and record the changes before the next deployment.", aliases: [] },
  { name: "release", source: "project", description: "Підготуй короткі нотатки до релізу", filePath: "/work/.openchamber/snippets/release.md", content: "Summarize the release", aliases: [] },
  { name: "audit", source: "global", filePath: "/settings/snippets/audit.md", content: "Check the project against the audit checklist", aliases: [] },
];
export type SnippetsFixture = { name: string; empty?: boolean; projectOnly?: boolean; globalOnly?: boolean; dirty?: boolean; failDelete?: boolean; fine?: boolean; rtl?: boolean; width?: number };
export const snippetsStates: readonly SnippetsFixture[] = [
  { name: "mixed", fine: true },
  { name: "empty", empty: true, fine: true },
  { name: "project-only", projectOnly: true, fine: true },
  { name: "global-only", globalOnly: true, fine: true },
  { name: "unsaved", dirty: true, fine: true },
  { name: "touch" },
  { name: "delete-fails", failDelete: true },
  { name: "narrow-rtl", width: 200, rtl: true },
];
export const snippetsFor = (state: SnippetsFixture) => state.empty ? [] : SNIPPETS.filter((snippet) => (!state.projectOnly || snippet.source === "project") && (!state.globalOnly || snippet.source === "global"));
