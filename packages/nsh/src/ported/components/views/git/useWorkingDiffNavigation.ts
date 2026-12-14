import { useMemo } from "react";

import type { DiffFindAnchor, UseDiffFindResult } from "@/components/views/diffFind/useDiffFind";
import type { DiffData, DiffFindReveal } from "@/components/views/diffView/types";
import { entryOf } from "@/components/views/git/workingChangeGroups";
import type { WorkingChangesGroup } from "@/components/views/git/workingChangeGroups";
import { parseWorkingEntryKey, sameWorkingEntry, sectionEntryKey, workingSectionId } from "@/components/views/git/workingEntry";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import type { DiffFindMatch, DiffFindSide } from "@/lib/diff/diffFind";

type FindViewer = {
  setFindHighlights: (matches: readonly DiffFindMatch[], activeIndex: number) => void;
  scrollToLine: (request: { lineNumber: number; side: DiffFindSide; align: "center" }) => boolean;
};
type WordRequest = Omit<DiffFindAnchor, "filePath"> & { word: string };

export type WorkingEntryFindProps = {
  registerViewerRef: (path: string, handle: FindViewer | null) => void;
  onFindWordRequest: (path: string, request: WordRequest) => void;
  onFullContextChange: (path: string, full: boolean) => void;
  findReveal: DiffFindReveal | null;
};

type WorkingFind = {
  diffFind?: UseDiffFindResult;
  findFocusNonce: number;
  findReveal: DiffFindReveal | null;
  registerViewerRef: WorkingEntryFindProps["registerViewerRef"];
  handleFindWordRequest: WorkingEntryFindProps["onFindWordRequest"];
  handleFullContextChange: WorkingEntryFindProps["onFullContextChange"];
};

type WorkingDiffNavigationOptions = {
  visible: boolean;
  groups: readonly WorkingChangesGroup[];
  currentEntry: WorkingEntry | null;
  review: {
    isReviewed: (entry: WorkingEntry) => boolean;
    toggleReviewed: (entry: WorkingEntry, diff: DiffData | null) => void;
  };
  focus: (entry: WorkingEntry) => void;
  restoreSurfaceFocus?: () => void;
  find?: WorkingFind;
};

export function useWorkingDiffNavigation({ visible, groups, currentEntry, review, focus, restoreSurfaceFocus, find }: WorkingDiffNavigationOptions) {
  const stepOrder = useMemo(() => groups.flatMap((group) => group.entries.map((file) => entryOf(group, file.path))), [groups]);
  const handlersIn = useMemo(() => {
    const known = new Map<string, Omit<WorkingEntryFindProps, "findReveal">>();
    return (sectionId: string) => {
      const existing = known.get(sectionId);
      if (existing) return existing;
      const handlers = {
        registerViewerRef: (path: string, handle: FindViewer | null) => find?.registerViewerRef(sectionEntryKey(sectionId, path), handle),
        onFindWordRequest: (path: string, request: WordRequest) => find?.handleFindWordRequest(sectionEntryKey(sectionId, path), request),
        onFullContextChange: (path: string, full: boolean) => find?.handleFullContextChange(sectionEntryKey(sectionId, path), full),
      };
      known.set(sectionId, handlers);
      return handlers;
    };
  }, [find]);
  const findReveal = find?.findReveal;
  const revealed = findReveal ? parseWorkingEntryKey(findReveal.key) : null;
  const findPropsFor = (entry: WorkingEntry): WorkingEntryFindProps => {
    const sectionId = workingSectionId(entry.repository, entry.section);
    const sameSection = revealed?.repository === entry.repository && revealed.section === entry.section;
    const samePath = sameSection && (revealed.path === entry.path || (entry.path.endsWith("/") && revealed.path.startsWith(entry.path)));
    return {
      ...handlersIn(sectionId),
      findReveal: samePath && findReveal ? { key: revealed.path, nonce: findReveal.nonce } : null,
    };
  };

  const stepTo = (entry: WorkingEntry) => {
    restoreSurfaceFocus?.();
    focus(entry);
  };
  const indexOf = (entry: WorkingEntry | null) => stepOrder.findIndex((candidate) => sameWorkingEntry(candidate, entry));
  const toggleAndAdvance = (entry: WorkingEntry, diff: DiffData | null) => {
    const wasReviewed = review.isReviewed(entry);
    review.toggleReviewed(entry, diff);
    if (wasReviewed) return;
    const index = indexOf(entry);
    if (index < 0) return;
    const next = stepOrder.find((candidate, position) => position > index && !review.isReviewed(candidate));
    if (next) stepTo(next);
  };
  const step = (delta: -1 | 1) => {
    if (!visible) return;
    const current = indexOf(currentEntry);
    const index = current < 0 ? (delta > 0 ? 0 : stepOrder.length - 1) : current + delta;
    const next = stepOrder[index];
    if (next) stepTo(next);
  };
  const reviewAndAdvance = (entry: WorkingEntry | null = currentEntry) => {
    if (!visible || !entry || review.isReviewed(entry)) return false;
    toggleAndAdvance(entry, null);
    return true;
  };

  return { diffFind: find?.diffFind, findFocusNonce: find?.findFocusNonce ?? 0, findPropsFor, toggleAndAdvance, step, reviewAndAdvance };
}
