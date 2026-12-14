import React from "react";
import type { ViewProps, ViewRef } from "nsh";

import type { WorkingEntry } from "@/components/views/git/workingEntry";
import { useUIStore, type PendingDiffScope } from "@/stores/useUIStore";

const WIDE_PANEL_MIN_WIDTH = 720;

export type UnifiedPanelScope = Exclude<PendingDiffScope, "staged">;

export type WorkingFocusRequest = {
  path: string;
  staged: boolean;
  nonce: number;
};

export type GitPanelZoneLayout = {
  axis: "width" | "height";
  targetSize: number;
  animating: boolean;
};

type PanelOptions = {
  isActive: boolean;
  isMobile: boolean;
  diffScope: PendingDiffScope | null;
  onDiffScopeChange?: (scope: PendingDiffScope) => void;
  targetFilePath: string | null;
  zoneLayout?: GitPanelZoneLayout;
};

const normalizeScope = (
  raw: PendingDiffScope | null | undefined,
  fallback: UnifiedPanelScope = "working",
): UnifiedPanelScope => raw === "staged" ? "working" : raw ?? fallback;

function usePanelWidth(zoneLayout: GitPanelZoneLayout | undefined) {
  const [wideByWidth, setWideByWidth] = React.useState(false);
  const [pinnedWidth, setPinnedWidth] = React.useState<number | null>(null);
  const metrics = React.useRef<{ width: number; inset: number | null; pinned: number | null }>({ width: 0, inset: null, pinned: null });
  const root = React.useRef<ViewRef | null>(null);
  const measurementRevision = React.useRef(0);
  const currentLayout = React.useRef(zoneLayout);
  currentLayout.current = zoneLayout;

  const measureAtRest = React.useCallback((width: number) => {
    const layout = currentLayout.current;
    if (layout?.animating) return;
    metrics.current.width = width;
    if (width > 0 && layout?.axis === "width" && layout.targetSize > 0) {
      metrics.current.inset = layout.targetSize - width;
    }
    setWideByWidth(width >= WIDE_PANEL_MIN_WIDTH);
  }, []);

  const onLayout = React.useCallback<NonNullable<ViewProps["onLayout"]>>(({ bounds }) => {
    measurementRevision.current += 1;
    measureAtRest(bounds.size.width);
  }, [measureAtRest]);

  const setRootRef = React.useCallback((view: ViewRef | null) => {
    if (root.current === view) return;
    root.current = view;
    const revision = ++measurementRevision.current;
    if (!view || currentLayout.current?.animating) return;
    void view.measure().then((measurement) => {
      if (measurement && root.current === view && measurementRevision.current === revision) {
        measureAtRest(measurement.bounds.size.width);
      }
    }).catch(() => undefined);
  }, [measureAtRest]);

  const axis = zoneLayout?.axis;
  const target = zoneLayout?.targetSize;
  const animating = zoneLayout?.animating;
  React.useLayoutEffect(() => {
    const current = metrics.current;
    if (animating) {
      if (axis !== "width" || target === undefined || target <= 0 || current.inset === null) return;
      const width = Math.max(0, target - current.inset);
      current.pinned = width;
      setPinnedWidth(width);
      setWideByWidth(width >= WIDE_PANEL_MIN_WIDTH);
      return;
    }
    if (current.pinned !== null) {
      current.width = current.pinned;
      current.pinned = null;
      setPinnedWidth(null);
      setWideByWidth(current.width >= WIDE_PANEL_MIN_WIDTH);
    }
    if (axis === "width" && target !== undefined && target > 0 && current.width > 0) {
      current.inset = target - current.width;
    } else if (axis !== "width") {
      current.inset = null;
    }
  }, [animating, axis, target]);

  React.useLayoutEffect(() => () => {
    root.current = null;
    measurementRevision.current += 1;
  }, []);

  return { setRootRef, onLayout, pinnedWidth, wideByWidth };
}

export function useUnifiedGitPanel(options: PanelOptions) {
  const { isActive, isMobile, diffScope, onDiffScopeChange, targetFilePath, zoneLayout } = options;

  const pendingDiffFile = useUIStore((state) => state.pendingDiffFile);
  const pendingDiffStaged = useUIStore((state) => state.pendingDiffStaged);
  const pendingDiffScope = useUIStore((state) => state.pendingDiffScope);
  const pendingTurnDiffFile = useUIStore((state) => state.pendingTurnDiffFile);

  const [activeScope, setActiveScope] = React.useState<UnifiedPanelScope>(() =>
    normalizeScope(diffScope, useUIStore.getState().lastGitPanelScope),
  );
  const [prevDiffScope, setPrevDiffScope] = React.useState(diffScope);
  if (prevDiffScope !== diffScope) {
    setPrevDiffScope(diffScope);
    setActiveScope(normalizeScope(diffScope, useUIStore.getState().lastGitPanelScope));
  }

  const [expandedWorkingKeys, setExpandedWorkingKeys] = React.useState<Set<string>>(() => new Set());
  const [selectedWorkingEntry, setSelectedWorkingEntry] = React.useState<WorkingEntry | null>(null);
  const [focusRequest, setFocusRequest] = React.useState<WorkingFocusRequest | null>(null);

  const onDiffScopeChangeRef = React.useRef(onDiffScopeChange);
  onDiffScopeChangeRef.current = onDiffScopeChange;
  const handleScopeChange = React.useCallback((next: PendingDiffScope, scopeOptions?: { remember?: boolean }) => {
    const normalized = normalizeScope(next);
    setFocusRequest(null);
    setActiveScope(normalized);
    if (scopeOptions?.remember !== false) useUIStore.getState().setLastGitPanelScope(normalized);
    onDiffScopeChangeRef.current?.(normalized);
  }, []);

  const { wideByWidth, setRootRef, onLayout, pinnedWidth } = usePanelWidth(zoneLayout);
  if (!isActive && focusRequest !== null) setFocusRequest(null);
  const dropFocusRequest = React.useCallback(() => setFocusRequest(null), []);

  const [prevTargetFilePath, setPrevTargetFilePath] = React.useState<string | null>(null);
  if (isActive && targetFilePath && prevTargetFilePath !== targetFilePath) {
    setPrevTargetFilePath(targetFilePath);
    setFocusRequest((previous) => ({ path: targetFilePath, staged: diffScope === "staged", nonce: (previous?.nonce ?? 0) + 1 }));
  }

  React.useEffect(() => {
    if (isActive && pendingTurnDiffFile && activeScope !== "turn") handleScopeChange("turn", { remember: false });
  }, [activeScope, handleScopeChange, isActive, pendingTurnDiffFile]);

  React.useEffect(() => {
    if (!isActive || (!pendingDiffFile && !pendingDiffScope)) return;
    const scope = normalizeScope(pendingDiffScope);
    if (scope !== activeScope) handleScopeChange(scope, { remember: false });
    if (pendingDiffFile) {
      const staged = pendingDiffScope === "staged" || pendingDiffStaged;
      setFocusRequest((previous) => ({ path: pendingDiffFile, staged, nonce: (previous?.nonce ?? 0) + 1 }));
    }
    useUIStore.setState({ pendingDiffFile: null, pendingDiffStaged: false, pendingDiffScope: null });
  }, [activeScope, handleScopeChange, isActive, pendingDiffFile, pendingDiffScope, pendingDiffStaged]);

  const handleToggleWorkingEntryExpanded = React.useCallback((key: string, expanded: boolean) => {
    setExpandedWorkingKeys((previous) => {
      const next = new Set(previous);
      if (expanded) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  return {
    activeScope,
    handleScopeChange,
    setRootRef,
    onLayout,
    pinnedWidth,
    isWide: !isMobile && wideByWidth,
    expandedWorkingKeys,
    setExpandedWorkingKeys,
    handleToggleWorkingEntryExpanded,
    selectedWorkingEntry,
    setSelectedWorkingEntry,
    focusRequest,
    dropFocusRequest,
  };
}
