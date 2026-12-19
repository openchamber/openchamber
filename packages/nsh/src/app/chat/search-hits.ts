import { isSearchableQuery, MIN_QUERY_TERM_LENGTH, searchMessages, type MessageSearchHit } from "@/lib/messageSearch";

import type { ChatSearchBarProps } from "../../ui/chat-search-bar";

type SearchResults = NonNullable<ChatSearchBarProps["searchResults"]>;
const SEARCH_PAGE_SIZE = 200;
const SEARCH_MAX_PAGES = 5;

const toHighlightTerms = (query: string): string[] => query
  .trim()
  .split(/\s+/)
  .filter((term) => Array.from(term).length >= MIN_QUERY_TERM_LENGTH)
  .map((term) => term.toLowerCase());

export const loadSearchHits: SearchResults = async ({ query, sessionId, signal }): Promise<Awaited<ReturnType<SearchResults>>> => {
  if (!isSearchableQuery(query)) return { status: "too-short" };
  const hits: MessageSearchHit[] = [];
  let before: string | null = null;
  for (let page = 0; page < SEARCH_MAX_PAGES; page += 1) {
    const result = await searchMessages({ query, sessionId, order: "asc", limit: SEARCH_PAGE_SIZE, before, signal });
    if (result.status === "unavailable") return { status: "unavailable" };
    if (result.status === "query-too-short") return { status: "too-short" };
    hits.push(...result.hits);
    if (!result.next) break;
    before = result.next;
  }
  return { status: "ready", hits, terms: toHighlightTerms(query) };
};
