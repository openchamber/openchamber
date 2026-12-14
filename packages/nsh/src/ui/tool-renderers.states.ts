import type { WebSearchOutput } from "@/lib/opencode/websearch";

export type ToolRenderersState =
  | { id: string; width: number; direction: "ltr" | "rtl"; kind: "grep" | "glob"; output: string; isMobile: boolean; unstyled?: boolean }
  | { id: string; width: number; direction: "ltr" | "rtl"; kind: "websearch"; output: string; parsed: WebSearchOutput | null; unstyled?: boolean };

const GREP_OUTPUT = [
  "src/lib/session.ts:12:export const loadSession = async (id: string) => {",
  "src/lib/session.ts:48:  return loadSession(parent);",
  "src/ui/session-row.tsx:7:import { loadSession } from \"../lib/session\";",
].join("\n");

const GREP_WITHOUT_LINES = ["README.md:Use loadSession to read a session", "README.md:"].join("\n");

const GLOB_OUTPUT = ["src/ui/button.tsx", "src/ui/card.tsx", "src/ui/a-component-with-a-file-name-long-enough-to-truncate.tsx", "src/lib/session.ts", "package.json"].join("\n");

const WEB_RESULTS = [
  "## [Native Shell layout](https://www.example.com/docs/layout)",
  "Published: 2026-03-02",
  "Views lay out with flexbox, as on the web.",
  "## [https://example.org/notes](https://example.org/notes)",
  "Notes without a title.",
].join("\n");

const WEB_PARSED: WebSearchOutput = {
  kind: "results",
  results: [
    { url: "https://www.example.com/docs/layout", host: "example.com", title: "Native Shell layout", published: "2026-03-02", snippet: "Views lay out with flexbox, as on the web." },
    { url: "https://example.org/notes", host: "example.org", title: null, published: null, snippet: "Notes without a title." },
  ],
};

export const toolRenderersStates: readonly ToolRenderersState[] = [
  { id: "tool-renderers-grep", width: 520, direction: "ltr", kind: "grep", output: GREP_OUTPUT, isMobile: false },
  { id: "tool-renderers-grep-one", width: 520, direction: "ltr", kind: "grep", output: "src/lib/session.ts:12:export const loadSession", isMobile: false },
  { id: "tool-renderers-grep-no-lines", width: 520, direction: "ltr", kind: "grep", output: GREP_WITHOUT_LINES, isMobile: false },
  { id: "tool-renderers-grep-unstyled", width: 520, direction: "ltr", kind: "grep", output: GREP_OUTPUT, isMobile: false, unstyled: true },
  { id: "tool-renderers-grep-mobile", width: 320, direction: "ltr", kind: "grep", output: GREP_OUTPUT, isMobile: true },
  { id: "tool-renderers-grep-empty", width: 520, direction: "ltr", kind: "grep", output: "  \n", isMobile: false },
  { id: "tool-renderers-glob", width: 520, direction: "ltr", kind: "glob", output: GLOB_OUTPUT, isMobile: false },
  { id: "tool-renderers-glob-one", width: 520, direction: "ltr", kind: "glob", output: "package.json", isMobile: false },
  { id: "tool-renderers-glob-mobile", width: 320, direction: "ltr", kind: "glob", output: GLOB_OUTPUT, isMobile: true },
  { id: "tool-renderers-glob-unstyled", width: 520, direction: "ltr", kind: "glob", output: GLOB_OUTPUT, isMobile: false, unstyled: true },
  { id: "tool-renderers-glob-empty", width: 520, direction: "ltr", kind: "glob", output: "", isMobile: false },
  { id: "tool-renderers-websearch", width: 520, direction: "ltr", kind: "websearch", output: WEB_RESULTS, parsed: WEB_PARSED },
  { id: "tool-renderers-websearch-empty", width: 520, direction: "ltr", kind: "websearch", output: "No search results found.", parsed: { kind: "empty" } },
  { id: "tool-renderers-websearch-markdown", width: 520, direction: "ltr", kind: "websearch", output: "Search failed: **rate limited**, try again later.", parsed: null },
  { id: "tool-renderers-narrow", width: 160, direction: "ltr", kind: "glob", output: GLOB_OUTPUT, isMobile: false },
  { id: "tool-renderers-rtl", width: 520, direction: "rtl", kind: "grep", output: GREP_OUTPUT, isMobile: false },
];
