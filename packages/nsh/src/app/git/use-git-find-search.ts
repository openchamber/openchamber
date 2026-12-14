import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { DIFF_FIND_QUERY_DEBOUNCE_MS } from "@/components/views/diffFind/useDiffFind";
import type { DiffFindAnchor, DiffFindSource, UseDiffFindResult } from "@/components/views/diffFind/useDiffFind";
import { findMatchesInFileDiff } from "@/lib/diff/diffFind";
import type { DiffFindMatch } from "@/lib/diff/diffFind";

import { isFindRevealFor } from "../../ui/diff-data";
import { leafFindReads, settleFindRead, syncFindReads } from "./git-find-cache";
import type { FindCache, FindRead } from "./git-find-cache";

type Selection = { anchor: DiffFindAnchor; index: number; after?: boolean };

const NO_SOURCES: readonly DiffFindSource[] = [];

function sameMatch(a: DiffFindAnchor, b: DiffFindAnchor): boolean {
  return a.filePath === b.filePath && a.side === b.side && a.lineNumber === b.lineNumber && a.spanStart === b.spanStart;
}

function nearestMatchInFile(matches: DiffFindMatch[], anchor: DiffFindAnchor): number {
  let firstInFile = -1;
  let nearest = -1;
  let lineDistance = Infinity;
  let columnDistance = Infinity;
  for (const [index, match] of matches.entries()) {
    if (match.filePath !== anchor.filePath) continue;
    if (firstInFile < 0) firstInFile = index;
    if (match.side !== anchor.side) continue;
    const lines = Math.abs(match.lineNumber - anchor.lineNumber);
    const columns = Math.abs(match.spanStart - anchor.spanStart);
    if (lines > lineDistance || (lines === lineDistance && columns >= columnDistance)) continue;
    nearest = index;
    lineDistance = lines;
    columnDistance = columns;
  }
  return nearest < 0 ? firstInFile : nearest;
}

const clearWordAnchor = (selection: Selection | null) => selection?.after ? null : selection;

export function useGitFindSearch(buildSources: () => readonly DiffFindSource[]): UseDiffFindResult {
  const [session, setSession] = useState({ isOpen: false });
  const { isOpen } = session;
  const sources = useMemo(() => session.isOpen ? buildSources() : NO_SOURCES, [buildSources, session]);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [savedCache, setCache] = useState<FindCache>(() => ({ sources: NO_SOURCES, generation: 0, reads: [] }));
  const cache = syncFindReads(savedCache, sources);
  if (cache !== savedCache) setCache(cache);

  const running = useRef<FindRead | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const leaves = useMemo(() => leafFindReads(cache.reads), [cache.reads]);
  const nextRead = isOpen ? leaves.find((read) => read.result.kind === "pending") : undefined;
  useEffect(() => {
    if (!nextRead || running.current) return;
    running.current = nextRead;
    const read = async () => {
      let result: Awaited<ReturnType<DiffFindSource["load"]>> | undefined;
      try {
        result = await nextRead.source.load();
      } catch {
        result = undefined;
      }
      if (!mounted.current || running.current !== nextRead) return;
      running.current = null;
      setCache((current) => ({ ...current, reads: settleFindRead(current.reads, nextRead, result) }));
    };
    void read();
  }, [cache, nextRead]);

  useEffect(() => {
    if (query === appliedQuery) return;
    const timer = window.setTimeout(() => {
      setAppliedQuery(query);
      setSelection(null);
    }, DIFF_FIND_QUERY_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [appliedQuery, query]);

  const matches = useMemo(() => {
    const needle = appliedQuery.trim();
    if (!isOpen || !needle) return [];
    return leaves.flatMap(({ source, result }) => result.kind === "patch" && result.diff
      ? findMatchesInFileDiff(result.diff, source.filePath, needle, { layout: source.layout })
      : []);
  }, [appliedQuery, isOpen, leaves]);
  const isSearching = nextRead !== undefined;
  const exactIndex = selection ? matches.findIndex((match) => sameMatch(match, selection.anchor)) : -1;
  const waiting = selection && exactIndex < 0 && isSearching && (selection.after || leaves.some(({ source, result }) =>
    result.kind === "pending" && isFindRevealFor(source.filePath, selection.anchor.filePath)));
  let currentIndex = -1;
  if (isOpen && !waiting && matches.length > 0) {
    if (exactIndex >= 0) currentIndex = selection?.after ? (exactIndex + 1) % matches.length : exactIndex;
    else {
      const sameFileIndex = selection && !selection.after ? nearestMatchInFile(matches, selection.anchor) : -1;
      currentIndex = sameFileIndex >= 0 ? sameFileIndex : Math.min(selection?.index ?? 0, matches.length - 1);
    }
  }
  const currentMatch = matches[currentIndex] ?? null;
  if (currentMatch && (currentIndex !== selection?.index || selection.after || !sameMatch(currentMatch, selection.anchor))) {
    setSelection({ anchor: currentMatch, index: currentIndex });
  }

  const openBar = () => {
    setSession((current) => current.isOpen ? current : { isOpen: true });
  };
  const close = useCallback(() => {
    running.current = null;
    setCache((current) => syncFindReads(current, NO_SOURCES));
    setSelection(clearWordAnchor);
    setSession((current) => current.isOpen ? { isOpen: false } : current);
  }, []);
  const step = (direction: 1 | -1) => {
    if (matches.length === 0) return;
    setSelection((current) => {
      const selected = current ? matches.findIndex((match) => sameMatch(match, current.anchor)) : -1;
      const from = selected < 0 && direction === -1 ? 0 : selected;
      const index = (from + direction + matches.length) % matches.length;
      return { anchor: matches[index], index };
    });
  };
  return {
    isOpen, query, matches, currentMatch, currentIndex, isSearching,
    failedCount: isOpen ? leaves.filter((read) => read.result.kind === "failed").length : 0,
    open: () => {
      setSelection(clearWordAnchor);
      openBar();
    },
    close,
    setQuery: (next) => {
      setSelection(clearWordAnchor);
      setQuery(next);
    },
    openWithQuery: (next, anchor) => {
      setQuery(next);
      setAppliedQuery(next);
      setSelection(anchor ? { anchor, index: 0, after: true } : null);
      openBar();
    },
    next: () => step(1),
    previous: () => step(-1),
  };
}
