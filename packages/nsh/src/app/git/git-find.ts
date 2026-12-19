import { useCallback, useEffect, useState } from "react";

import type { DiffFindSource } from "@/components/views/diffFind/useDiffFind";
import type { DiffFindReveal } from "@/components/views/diffView/types";

import { useDiffFindSurface } from "../../ported/components/views/diffFind/useDiffFindSurface";
import type { DiffFindWordRequest, PierreDiffViewerHandle } from "../../ui/pierre-diff-viewer";
import { useGitFindSearch } from "./use-git-find-search";

const NO_SOURCES: DiffFindSource[] = [];

function scopeSource(source: DiffFindSource, prefix: string): DiffFindSource {
  return {
    ...source,
    filePath: `${prefix}${source.filePath}`,
    load: async () => {
      const loaded = await source.load();
      return loaded && "nestedSources" in loaded
        ? { nestedSources: loaded.nestedSources.map((child) => scopeSource(child, prefix)) }
        : loaded;
    },
  };
}

export function useGitFind(
  buildSources: (isFullContext: (key: string) => boolean) => readonly DiffFindSource[],
  visible: boolean,
  scopeKey: string,
) {
  const prefix = `${JSON.stringify(scopeKey)}:`;
  const [fullContext, setFullContext] = useState<ReadonlySet<string>>(() => new Set());
  const [reveal, setReveal] = useState<{ scopeKey: string; match: DiffFindReveal; mounted: boolean } | null>(null);
  const buildScopedSources = useCallback(() => visible
    ? buildSources((key) => fullContext.has(`${prefix}${key}`)).map((source) => scopeSource(source, prefix))
    : NO_SOURCES, [buildSources, fullContext, prefix, visible]);
  const find = useGitFindSearch(buildScopedSources);
  const { close } = find;
  useEffect(() => {
    if (!visible) close();
  }, [close, visible]);
  const surface = useDiffFindSurface({
    find, visible, scopeKey,
    reveal: ({ filePath }, mounted) => {
      if (!filePath.startsWith(prefix)) return;
      setReveal((before) => ({ scopeKey, match: { key: filePath.slice(prefix.length), nonce: (before?.match.nonce ?? 0) + 1 }, mounted }));
    },
  });
  const { registerViewer, openOnWord, claimFind, scrollToLocation } = surface;
  return {
    bar: { find, focusNonce: surface.focusNonce, onOpen: () => claimFind("surface") },
    reveal: visible && find.isOpen && reveal?.scopeKey === scopeKey
      && find.currentMatch?.filePath === `${prefix}${reveal.match.key}` ? reveal : null,
    registerViewer: useCallback((key: string, viewer: PierreDiffViewerHandle | null) => registerViewer(`${prefix}${key}`, viewer), [prefix, registerViewer]),
    claimFind,
    scrollToLocation: useCallback((target: Parameters<typeof scrollToLocation>[0]) => scrollToLocation({ ...target, filePath: `${prefix}${target.filePath}` }), [prefix, scrollToLocation]),
    openOnWord: useCallback((key: string, request: DiffFindWordRequest) => openOnWord(`${prefix}${key}`, request), [openOnWord, prefix]),
    onFullContextChange: useCallback((key: string, full: boolean) => setFullContext((previous) => {
      const scoped = `${prefix}${key}`;
      if (previous.has(scoped) === full) return previous;
      const next = new Set(previous);
      if (full) next.add(scoped);
      else next.delete(scoped);
      return next;
    }), [prefix]),
  };
}
