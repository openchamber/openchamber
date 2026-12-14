import type { Snippet } from "@/types/snippet";

export type SnippetQuickCreateSave = "ok" | "taken" | "failed" | "pending";

export type SnippetQuickCreateDialogFixtureState = {
  id: string;
  frame: { width: number; height: number };
  direction: "ltr" | "rtl";
  name?: string;
  content: string;
  save: SnippetQuickCreateSave;
};

const FRAME = { width: 640, height: 640 };

export const snippetQuickCreateSnippets: Snippet[] = [
  { name: "review", content: "Review the diff for correctness.", aliases: ["rv"], filePath: "/home/user/.config/opencode/snippets/review.md", source: "global" },
  { name: "summarize-the-diff", content: "Summarize the diff.", aliases: [], filePath: "/workspace/.opencode/snippets/summarize-the-diff.md", source: "project" },
];

const LONG_CONTENT = [
  "Summarize the diff in three bullet points, then list every file that changed with one sentence on why it changed.",
  "Call out anything that looks like a regression, a missed caller or a broken edge case, and quote the line.",
  "Finish with the commands a reviewer can run to check the change on their own machine.",
].join("\n\n");

export const snippetQuickCreateDialogStates: readonly SnippetQuickCreateDialogFixtureState[] = [
  { id: "snippet-quick-create-dialog", frame: FRAME, direction: "ltr", content: "Explain what this function returns when the list is empty.", save: "ok" },
  { id: "snippet-quick-create-dialog-suggested-taken", frame: FRAME, direction: "ltr", content: "Summarize the diff, please.", save: "ok" },
  { id: "snippet-quick-create-dialog-new", frame: FRAME, direction: "ltr", content: "", save: "ok" },
  { id: "snippet-quick-create-dialog-named", frame: FRAME, direction: "ltr", name: "explain-empty", content: "Explain what this function returns when the list is empty.", save: "ok" },
  { id: "snippet-quick-create-dialog-taken", frame: FRAME, direction: "ltr", name: "rv", content: "Review the diff again.", save: "taken" },
  { id: "snippet-quick-create-dialog-invalid", frame: FRAME, direction: "ltr", name: "-draft", content: "Draft text.", save: "ok" },
  { id: "snippet-quick-create-dialog-failed", frame: FRAME, direction: "ltr", name: "will-fail", content: "Text the server refuses.", save: "failed" },
  { id: "snippet-quick-create-dialog-pending", frame: FRAME, direction: "ltr", name: "slow-save", content: "Text the server takes long to save.", save: "pending" },
  { id: "snippet-quick-create-dialog-long", frame: FRAME, direction: "ltr", name: "a-snippet-name-long-enough-to-run-past-the-status-line-under-the-name-field-and-truncate", content: LONG_CONTENT, save: "ok" },
  { id: "snippet-quick-create-dialog-narrow", frame: { width: 360, height: 640 }, direction: "ltr", content: "Explain what this function returns when the list is empty.", save: "ok" },
  { id: "snippet-quick-create-dialog-rtl", frame: FRAME, direction: "rtl", content: "Explain what this function returns when the list is empty.", save: "ok" },
];

export function snippetQuickCreateDialogState(unit: string | undefined) {
  return snippetQuickCreateDialogStates.find(({ id }) => id === unit) ?? snippetQuickCreateDialogStates[0];
}
