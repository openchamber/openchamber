import { cleanup, effect, platform, signal, untracked } from "nsh";
import type { Accessor, JSX } from "nsh";

import { DEFAULT_CONTEXT_LIMIT } from "@/components/chat/work-status/contextUsage";
import { isMiniChatWindow } from "@/lib/miniChatWindow";
import { CONTEXT_ZONE_DEFAULT_WIDTH, isZoneShown, resolveZoneActiveTab, showsFileTreeOnly, sideZoneWidth } from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { findLatestContextFill } from "@/stores/utils/tokenUtils";

import { contextPanelWindow } from "../../host/context-panel-window";
import { webPanelDetached } from "../../host/web-context-window";
import { setWorkStatusColumn, useRightSlotStore } from "../../ported/components/layout/rightSlot";
import { memo, select, snapshot, track } from "../../state/bind";
import type { HeaderContextReading } from "../../ui/header-context-usage";
import { WorkStatusPanel } from "../../ui/work-status-panel";
import { chatAreaWidth, resolveWorkStatusPlacement } from "./work-status-placement";
import type { WorkStatusPlacement } from "./work-status-placement";
import { createWorkStatusSections } from "./work-status-sections";
import type { WorkStatusSources } from "./work-status-sections";

export type WorkStatusCardInput = {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  panelDirectory?: Accessor<string | null>;
  working: Accessor<boolean>;
  repositoryEnabled: Accessor<boolean>;
  historyLoaded?: Accessor<boolean>;
  sources?: WorkStatusSources;
  testID?: string;
};

export type WorkStatusCard = {
  placement: Accessor<WorkStatusPlacement>;
  overlay: () => JSX.Element | null;
  measure: (width: number, height: number) => void;
};

export type WorkStatusContextUsage = {
  reading: HeaderContextReading | null;
  totalCost: number | null;
  contextLimit: number;
};

type ContextZone = { open: boolean; width: number; expanded: boolean };

const COMPACTED = -1;

const samePlacement = (a: WorkStatusPlacement, b: WorkStatusPlacement) =>
  a.mountable === b.mountable && a.fits === b.fits && a.showPanel === b.showPanel && a.overlayMountable === b.overlayMountable
  && a.showOverlay === b.showOverlay && a.reserved === b.reserved && a.besidePanel === b.besidePanel;
const sameZone = (a: ContextZone, b: ContextZone) => a.open === b.open && a.width === b.width && a.expanded === b.expanded;

const contextUsage = signal<WorkStatusContextUsage | null>(null);
let usageOwner: object | null = null;

export const workStatusContextUsage: Accessor<WorkStatusContextUsage | null> = contextUsage;

export function createWorkStatusCard(input: WorkStatusCardInput): WorkStatusCard {
  const part = (name: string) => (input.testID ? `${input.testID}-${name}` : undefined);
  const areaWidth = signal<number | null>(null);
  const areaHeight = signal<number | null>(null);
  const contextZone = memo((): ContextZone => {
    const state = track(useUIStore);
    const directory = (input.panelDirectory ?? input.directory)();
    const key = directory ? normalizeContextPanelDirectoryKey(directory) : "";
    const panel = key ? state.contextPanelByDirectory[key] : undefined;
    const open = !contextPanelWindow() && !webPanelDetached() && isZoneShown(panel, state.contextSurfaceZones, "right");
    const tab = panel ? resolveZoneActiveTab(panel, state.contextSurfaceZones, "right") : null;
    return {
      open,
      width: panel && tab ? sideZoneWidth(panel, tab, "right", state) : CONTEXT_ZONE_DEFAULT_WIDTH,
      expanded: Boolean(panel?.expanded && open && tab && !showsFileTreeOnly(panel, tab, state)),
    };
  }, sameZone);
  const enabled = select(useUIStore, (state) => state.workStatusPanelEnabled);
  const overlayOpen = select(useUIStore, (state) => state.workStatusOverlayOpen);
  const host = select(useRightSlotStore, (state) => state.workStatusHost);
  const placement = memo(() => resolveWorkStatusPlacement({
    areaWidth: chatAreaWidth() ?? areaWidth(),
    isMobile: platform.idiom === "phone",
    isVSCode: false,
    pinned: false,
    miniChat: isMiniChatWindow(),
    enabled: enabled(),
    overlayOpen: overlayOpen(),
    contextOpen: contextZone().open,
    contextWidth: contextZone().width,
    contextExpanded: contextZone().expanded,
  }), samePlacement);
  const mountable = memo(() => placement().mountable);
  const sections = createWorkStatusSections({
    sessionId: input.sessionId,
    directory: input.directory,
    visible: () => placement().showPanel || placement().showOverlay,
    working: input.working,
    repositoryEnabled: input.repositoryEnabled,
    historyLoaded: input.historyLoaded,
  }, input.sources);

  effect(() => {
    const fits = placement().fits;
    untracked(() => snapshot(useUIStore).setWorkStatusPanelFits(fits));
  });
  effect(() => {
    const shown = placement().showPanel;
    untracked(() => snapshot(useUIStore).setWorkStatusPanelVisible(shown));
  });
  cleanup(() => {
    snapshot(useUIStore).setWorkStatusPanelFits(false);
    snapshot(useUIStore).setWorkStatusPanelVisible(false);
  });
  effect(() => {
    const current = host();
    if (!current) {
      const { reserved, besidePanel } = placement();
      untracked(() => setWorkStatusColumn(reserved, besidePanel));
      return () => setWorkStatusColumn(false, false);
    }
    if (!mountable()) return;
    return untracked(() => current.mount(() => (
      <WorkStatusPanel
        testID={part("work-status")}
        visible={placement().showPanel}
        reserved={placement().reserved}
        besidePanel={placement().besidePanel}
        sessionId={input.sessionId()}
        directory={input.directory()}
        repositoryEnabled={input.repositoryEnabled()}
        sections={sections()}
        onColumnChange={setWorkStatusColumn}
      />
    )));
  });

  const fillTokens = memo(() => {
    if (!input.sessionId()) return null;
    const fill = findLatestContextFill(sections.messages());
    return !fill ? null : fill.state === "measured" ? fill.totalTokens : COMPACTED;
  });
  const contextLimit = memo(() => sections.contextLimit() ?? 0);
  const totalCost = memo(() => sections.cost().totalCost);
  const owner = {};
  effect(() => {
    const sessionId = input.sessionId();
    const tokens = fillTokens();
    const value: WorkStatusContextUsage = {
      reading: sessionId && tokens !== null ? {
        sessionId,
        fill: tokens === COMPACTED ? { state: "compacted" } : { state: "measured", totalTokens: tokens },
        limit: contextLimit() > 0 ? contextLimit() : DEFAULT_CONTEXT_LIMIT,
      } : null,
      totalCost: totalCost(),
      contextLimit: contextLimit(),
    };
    untracked(() => {
      usageOwner = owner;
      contextUsage.set(value);
    });
  });
  cleanup(() => {
    if (usageOwner !== owner) return;
    usageOwner = null;
    contextUsage.set(null);
  });

  const overlay = () => placement().overlayMountable ? (
    <WorkStatusPanel
      testID={part("work-status-overlay")}
      overlay
      visible={placement().showOverlay}
      sessionId={input.sessionId()}
      directory={input.directory()}
      repositoryEnabled={input.repositoryEnabled()}
      sections={sections()}
      availableHeight={() => areaHeight()}
    />
  ) : null;

  return {
    placement,
    overlay,
    measure: (width, height) => {
      areaWidth.set(width);
      areaHeight.set(height > 0 ? height : null);
    },
  };
}
