import type { WebSearchOutput } from "@/lib/opencode/websearch";

export type WebSearchResultsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  output: WebSearchOutput;
  providerId: string | null;
  providerName?: string;
};

export const NAMED_PROVIDER = { id: "exa", name: "Exa" } as const;

const RESULTS: WebSearchOutput = {
  kind: "results",
  results: [
    { url: "https://www.example.com/docs/layout", host: "example.com", title: "Native Shell layout", published: "2026-03-02", snippet: "Views lay out with flexbox, as on the web." },
    { url: "https://example.org/notes", host: "example.org", title: null, published: null, snippet: "Notes without a title." },
    { url: "https://example.net/a", host: "example.net", title: "A result without a snippet", published: "2025-12-31T10:00:00Z", snippet: null },
  ],
};

const LONG: WebSearchOutput = {
  kind: "results",
  results: [
    {
      url: "https://docs.example.com/guides/a-very-long-path/that-keeps-going",
      host: "docs.example.com",
      title: "A search result title long enough to be cut with an ellipsis at the end of its single line",
      published: "2026-06-15",
      snippet: "A snippet that runs long enough to wrap onto a second line and then be clamped there, the way React's line-clamp-2 keeps two lines of the page's description and drops the rest of it.",
    },
  ],
};

export const webSearchResultsStates: readonly WebSearchResultsState[] = [
  { id: "web-search-results-results", width: 420, direction: "ltr", output: RESULTS, providerId: null },
  { id: "web-search-results-empty", width: 420, direction: "ltr", output: { kind: "empty" }, providerId: null },
  { id: "web-search-results-provider-named", width: 420, direction: "ltr", output: RESULTS, providerId: NAMED_PROVIDER.id, providerName: NAMED_PROVIDER.name },
  { id: "web-search-results-provider-id", width: 420, direction: "ltr", output: { kind: "empty" }, providerId: "custom-search" },
  { id: "web-search-results-long", width: 420, direction: "ltr", output: LONG, providerId: null },
  { id: "web-search-results-narrow", width: 180, direction: "ltr", output: RESULTS, providerId: null },
  { id: "web-search-results-rtl", width: 420, direction: "rtl", output: RESULTS, providerId: NAMED_PROVIDER.id, providerName: NAMED_PROVIDER.name },
];
