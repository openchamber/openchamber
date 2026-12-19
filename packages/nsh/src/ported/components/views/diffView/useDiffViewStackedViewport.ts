import { useCallback, useEffect, useRef } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { Bounds } from "nsh";
import { findDiffScrollAnchor } from "@/components/views/diffScrollAnchor";
import type { DiffScrollAnchor } from "@/components/views/diffScrollAnchor";
import type { DiffScope, FileEntry } from "@/components/views/diffView/types";

const SIDE_BY_SIDE_MIN_WIDTH = 1100;
const MOUNT_MARGIN = 300;

type Layout = "inline" | "side-by-side";
type UpdatePaths = Dispatch<SetStateAction<Set<string>>>;

type DiffViewStackedViewportOptions = {
  effectiveDirectory: string | undefined;
  activeDiffScope: DiffScope;
  setExpandedFiles: UpdatePaths;
  setMountedStackedFiles: UpdatePaths;
  expandedFiles: Set<string>;
  lastScrollAnchorRef: RefObject<DiffScrollAnchor | null>;
  diffFileLayout: Record<string, Layout>;
  diffLayoutPreference: "dynamic" | Layout;
  screenWidth: number;
  changedFilePathsKey: string;
  changedFiles: FileEntry[];
  stackedDefaultCollapsedAll: boolean;
  visible: boolean;
  cancelPendingScrollAlignment: () => void;
  reviewedPaths?: ReadonlySet<string>;
};

function defaultExpandedCount(count: number): number {
  if (count <= 6) return count;
  if (count <= 12) return 6;
  if (count <= 25) return 4;
  return 2;
}

function retainPaths(previous: Set<string>, paths: Set<string>): Set<string> {
  const next = new Set([...previous].filter((path) => paths.has(path)));
  return next.size === previous.size ? previous : next;
}

export function useDiffViewStackedViewport(options: DiffViewStackedViewportOptions) {
  const latest = useRef(options);
  latest.current = options;
  const sections = useRef(new Map<string, Bounds>());
  const viewport = useRef<{ top: number; height: number } | null>(null);
  const scope = useRef<string | null>(null);
  const frame = useRef<number | null>(null);
  const {
    effectiveDirectory, activeDiffScope, changedFilePathsKey, stackedDefaultCollapsedAll,
    expandedFiles, visible, changedFiles, diffFileLayout, diffLayoutPreference, screenWidth,
  } = options;

  const sync = useCallback(() => {
    if (frame.current !== null || !latest.current.visible) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const view = viewport.current;
      const current = latest.current;
      if (!view || !current.visible) return;
      const positions: { path: string; top: number }[] = [];
      const visiblePaths: string[] = [];
      for (const [path, bounds] of sections.current) {
        const top = bounds.origin.y;
        positions.push({ path, top });
        if (current.expandedFiles.has(path) &&
            top + bounds.size.height >= view.top - MOUNT_MARGIN &&
            top <= view.top + view.height + MOUNT_MARGIN) {
          visiblePaths.push(path);
        }
      }
      current.lastScrollAnchorRef.current = findDiffScrollAnchor(view.top, positions);
      current.setMountedStackedFiles((previous) => {
        const next = new Set([...previous, ...visiblePaths]);
        return next.size === previous.size ? previous : next;
      });
    });
  }, []);

  useEffect(() => {
    const current = latest.current;
    const paths = changedFilePathsKey ? changedFilePathsKey.split("\0") : [];
    const pathSet = new Set(paths);
    const nextScope = JSON.stringify([effectiveDirectory, activeDiffScope, stackedDefaultCollapsedAll]);
    const initialize = scope.current !== nextScope;
    scope.current = nextScope;
    for (const path of sections.current.keys()) {
      if (!pathSet.has(path)) sections.current.delete(path);
    }
    current.setExpandedFiles((previous) => {
      if (!initialize) return retainPaths(previous, pathSet);
      if (stackedDefaultCollapsedAll) return new Set();
      const unreviewed = paths.filter((path) => !current.reviewedPaths?.has(path));
      return new Set(unreviewed.slice(0, defaultExpandedCount(paths.length)));
    });
    current.setMountedStackedFiles((previous) => initialize ? new Set() : retainPaths(previous, pathSet));
  }, [activeDiffScope, changedFilePathsKey, effectiveDirectory, stackedDefaultCollapsedAll]);

  useEffect(() => {
    sync();
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [changedFilePathsKey, expandedFiles, sync, visible]);

  const registerSectionRef = useCallback((path: string, bounds: Bounds | null) => {
    if (bounds) sections.current.set(path, bounds);
    else sections.current.delete(path);
    sync();
  }, [sync]);

  const updateViewport = useCallback((top: number, height: number) => {
    viewport.current = { top, height };
    sync();
  }, [sync]);

  const getLayoutForFile = useCallback((file: FileEntry): Layout => {
    const override = diffFileLayout[file.path];
    if (override) return override;
    if (diffLayoutPreference !== "dynamic") return diffLayoutPreference;
    return file.isNew || screenWidth < SIDE_BY_SIDE_MIN_WIDTH ? "inline" : "side-by-side";
  }, [diffFileLayout, diffLayoutPreference, screenWidth]);
  const currentLayoutForAllFiles: Layout | null = changedFiles.length === 0 ? null
    : changedFiles.every((file) => getLayoutForFile(file) === "side-by-side") ? "side-by-side" : "inline";

  const handleStackedEntryExpandedChange = useCallback((path: string, expanded: boolean) => {
    const current = latest.current;
    current.cancelPendingScrollAlignment();
    current.setExpandedFiles((previous) => {
      if (previous.has(path) === expanded) return previous;
      if (expanded) return new Set([...previous, path]);
      const next = new Set(previous);
      next.delete(path);
      return next;
    });
    if (!expanded) current.setMountedStackedFiles((previous) => {
      if (!previous.has(path)) return previous;
      const next = new Set(previous);
      next.delete(path);
      return next;
    });
  }, []);

  const handleExpandOrCollapseAll = useCallback(() => {
    const current = latest.current;
    current.cancelPendingScrollAlignment();
    current.setExpandedFiles((previous) => previous.size > 0
      ? new Set()
      : new Set(current.changedFiles.map((file) => file.path)));
    current.setMountedStackedFiles(new Set());
  }, []);

  return {
    registerSectionRef, updateViewport, handleStackedEntryExpandedChange, handleExpandOrCollapseAll,
    getLayoutForFile, currentLayoutForAllFiles,
  };
}
