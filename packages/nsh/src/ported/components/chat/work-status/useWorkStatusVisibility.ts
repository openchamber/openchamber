import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ViewProps, ViewRef } from "nsh";

import {
  CONTEXT_ZONE_DEFAULT_WIDTH,
  isZoneShown,
  resolveZoneActiveTab,
  showsFileTreeOnly,
  sideZoneWidth,
} from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

export const WORK_STATUS_PANEL_WIDTH = 300;
export const WORK_STATUS_COLUMN_WIDTH = WORK_STATUS_PANEL_WIDTH + 4 + 6;
export const WORK_STATUS_REQUIRED_ROW_WIDTH = WORK_STATUS_COLUMN_WIDTH + 560;

type OnLayout = NonNullable<ViewProps["onLayout"]>;

type Options = {
  isMobile: boolean;
  isVSCode: boolean;
  effectiveDirectory?: string | null;
  measuresChatArea?: boolean;
  pendingSidebarWidth?: () => number;
};

type Result = {
  fits: boolean;
  roomy: boolean;
  roomyBesidePanel: boolean;
  rowRef: (node: ViewRef | null) => void;
  onRowLayout: OnLayout;
  onAreaLayout: OnLayout;
  visible: boolean;
};

export function useWorkStatusVisibility(options: Options): Result {
  const directoryKey = options.effectiveDirectory ? normalizeContextPanelDirectoryKey(options.effectiveDirectory) : "";
  const open = useUIStore((state) => isZoneShown(
    directoryKey ? state.contextPanelByDirectory[directoryKey] : undefined, state.contextSurfaceZones, "right",
  ));
  const width = useUIStore((state) => {
    const panel = directoryKey ? state.contextPanelByDirectory[directoryKey] : undefined;
    const tab = panel ? resolveZoneActiveTab(panel, state.contextSurfaceZones, "right") : null;
    return panel && tab ? sideZoneWidth(panel, tab, "right", state) : CONTEXT_ZONE_DEFAULT_WIDTH;
  });
  const expanded = useUIStore((state) => {
    const panel = directoryKey ? state.contextPanelByDirectory[directoryKey] : undefined;
    if (!panel?.expanded || !isZoneShown(panel, state.contextSurfaceZones, "right")) return false;
    const tab = resolveZoneActiveTab(panel, state.contextSurfaceZones, "right");
    return tab !== null && !showsFileTreeOnly(panel, tab, state);
  });
  const enabled = useUIStore((state) => state.workStatusPanelEnabled);
  const sidebar = useUIStore((state) => state.workStatusPanelEnabled && state.isSidebarOpen);
  const [fit, setFit] = useState({ roomy: false, beside: false });
  const area = useRef<number | null>(null);
  const row = useRef<number | null>(null);
  const rowView = useRef<ViewRef | null>(null);
  const latest = useRef({ width, measuresChatArea: options.measuresChatArea, pendingSidebarWidth: options.pendingSidebarWidth });
  latest.current = { width, measuresChatArea: options.measuresChatArea, pendingSidebarWidth: options.pendingSidebarWidth };
  const applyWidth = useCallback(() => {
    const current = latest.current;
    const measured = current.measuresChatArea ? area.current : row.current;
    const finalWidth = measured === null ? 0 : measured + (current.pendingSidebarWidth?.() ?? 0);
    const roomy = finalWidth >= WORK_STATUS_REQUIRED_ROW_WIDTH;
    const beside = finalWidth >= WORK_STATUS_REQUIRED_ROW_WIDTH + current.width;
    setFit((previous) => previous.roomy === roomy && previous.beside === beside ? previous : { roomy, beside });
  }, []);
  const rowRef = useCallback((node: ViewRef | null) => {
    rowView.current = node;
    row.current = null;
    if (!latest.current.measuresChatArea) applyWidth();
    if (!node || latest.current.measuresChatArea) return;
    void node.measure().then((measurement) => {
      if (measurement && rowView.current === node && row.current === null) {
        row.current = measurement.bounds.size.width;
        applyWidth();
      }
    });
  }, [applyWidth]);
  const onRowLayout = useCallback<OnLayout>(({ bounds }) => {
    row.current = bounds.size.width;
    if (!latest.current.measuresChatArea) applyWidth();
  }, [applyWidth]);
  const onAreaLayout = useCallback<OnLayout>(({ bounds }) => {
    area.current = bounds.size.width;
    if (latest.current.measuresChatArea) applyWidth();
  }, [applyWidth]);
  useLayoutEffect(applyWidth, [applyWidth, width, sidebar, options.measuresChatArea, options.pendingSidebarWidth]);

  const roomy = !options.isMobile && fit.roomy;
  const roomyBesidePanel = roomy && fit.beside && !expanded;
  const fits = open && !options.isVSCode ? roomyBesidePanel : roomy;
  return { rowRef, onRowLayout, onAreaLayout, visible: enabled && fits, fits, roomy, roomyBesidePanel };
}
