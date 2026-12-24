import type { Snippet } from "@/types/snippet";

export type SnippetAutocompleteFixtureKind = "desktop" | "mobile";

export type SnippetAutocompleteState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  searchQuery: string;
  draftText?: string;
  maxHeight?: number;
  keys?: boolean;
};

const snippet = (name: string, extra: Partial<Snippet> = {}): Snippet => ({
  name,
  content: `${name} body`,
  aliases: [],
  filePath: `/snippets/${name}.md`,
  source: "global",
  ...extra,
});

export const SNIPPETS: readonly Snippet[] = [
  snippet("fix-pr", { aliases: ["ship"], description: "Fix the review comments on the open pull request and push" }),
  snippet("deploy", { content: "Run the deploy script\nthen watch the logs" }),
  snippet("release-notes", { source: "project", filePath: "/repo/.opencode/snippets/release-notes.md", description: "Draft release notes from the merged pull requests since the last tag" }),
  snippet("bisect"),
  snippet("changelog"),
  snippet("docs"),
  snippet("explain"),
  snippet("lint-fix"),
  snippet("review"),
  snippet("tests"),
];

export const SNIPPET_KEYS = ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"] as const;

export const snippetAutocompleteStates: readonly SnippetAutocompleteState[] = [
  { id: "snippet-autocomplete-all", width: 420, direction: "ltr", searchQuery: "", keys: true },
  { id: "snippet-autocomplete-filtered", width: 420, direction: "ltr", searchQuery: "fix" },
  { id: "snippet-autocomplete-alias", width: 420, direction: "ltr", searchQuery: "ship", draftText: "Run the CI", keys: true },
  { id: "snippet-autocomplete-save-draft", width: 420, direction: "ltr", searchQuery: "ship-it", draftText: "Run the CI and push", keys: true },
  { id: "snippet-autocomplete-create", width: 420, direction: "ltr", searchQuery: "brand-new", draftText: "  ", keys: true },
  { id: "snippet-autocomplete-invalid-name", width: 420, direction: "ltr", searchQuery: "two words" },
  { id: "snippet-autocomplete-max-height", width: 420, direction: "ltr", searchQuery: "", maxHeight: 120 },
  { id: "snippet-autocomplete-narrow", width: 200, direction: "ltr", searchQuery: "re" },
  { id: "snippet-autocomplete-rtl", width: 420, direction: "rtl", searchQuery: "de" },
];

export const snippetAutocompleteMobileStates: readonly SnippetAutocompleteState[] = [
  { id: "snippet-autocomplete-mobile", width: 360, direction: "ltr", searchQuery: "" },
];

export const snippetAutocompleteStatesOf = {
  desktop: snippetAutocompleteStates,
  mobile: snippetAutocompleteMobileStates,
} satisfies Record<SnippetAutocompleteFixtureKind, readonly SnippetAutocompleteState[]>;
