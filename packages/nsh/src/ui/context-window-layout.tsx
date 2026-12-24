import { effect, safeAreaInsets, Text, View } from "nsh";
import type { JSX } from "nsh";
import { isZoneShown, railDockOf } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { memo, track } from "../state/bind";
import { ContextPanel } from "./context-panel";
import { ContextPanelRail } from "./context-panel-rail";
import { ContextSurfacePanes } from "./context-surface-panes";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { GuestHosts } from "./guest-hosts";
import { ProjectActionsProvider } from "./project-actions-provider";
import { ThemeBackdrop } from "./theme-backdrop";
import { WindowsWindowControls } from "./windows-window-controls";
import { createZoneDragSurface, ZoneDragContext } from "./zone-drag";
import { ZoneDropOverlay } from "./zone-drop-overlay";

type Side = "left" | "right";
type PanelInputs = Omit<Parameters<typeof ContextPanel>[0], "zone" | "variant">;
type RailInputs = Parameters<typeof ContextPanelRail>[0];

export type ContextWindowLayoutProps = {
  effectiveDirectory?: string;
  followedSessionTitle?: string | null;
  desktop?: { macosMajor?: number; framelessControlsSide?: Side };
  windowControls?: Omit<Parameters<typeof WindowsWindowControls>[0], "visible" | "position">;
  panels?: Partial<Record<ContextZone, PanelInputs>>;
  paneOwner?: JSX.Element;
  renderPanel?: (zone: ContextZone, variant: "center" | "side") => JSX.Element;
  rail?: RailInputs;
  panes?: Parameters<typeof ContextSurfacePanes>[0];
  guests?: Parameters<typeof GuestHosts>[0];
  projectActions?: Omit<Parameters<typeof ProjectActionsProvider>[0], "children">;
  zoneDrop?: Parameters<typeof ZoneDropOverlay>[0];
  connectWindow?: () => (() => void) | void;
  withWindowProviders?: (children: JSX.Element) => JSX.Element;
  testID?: string;
};

const directoryName = (path?: string) => path?.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ?? "";

function ContextWindowHeader(props: Pick<ContextWindowLayoutProps, "effectiveDirectory" | "followedSessionTitle" | "desktop" | "windowControls" | "testID">) {
  return () => {
    const dir = direction();
    const macos = props.desktop?.macosMajor ?? 0;
    const macTrafficLights = Number.isFinite(macos) && macos > 0;
    const side = props.desktop?.framelessControlsSide;
    const atStart = side === getInlineStartSide(dir);
    const atEnd = Boolean(side && !atStart);
    const height = macTrafficLights ? macos >= 26 ? 44 : macos <= 15 ? 56 : 48 : 48;
    const controls = side ? <WindowsWindowControls {...props.windowControls} visible position={side} /> : null;
    const title = props.followedSessionTitle?.trim() || directoryName(props.effectiveDirectory);
    return (
      <View
        testID={props.testID ? `${props.testID}-header` : undefined}
        desktop={{ windowDrag: true }}
        class="relative shrink-0 select-none flex-row items-center gap-3"
        style={{ height, paddingLeft: macTrafficLights ? 88 : dir === "rtl" && atEnd ? 0 : 12, paddingRight: dir === "ltr" && atEnd ? 0 : 12 }}
      >
        {atStart ? controls : null}
        <Text testID={props.testID ? `${props.testID}-title` : undefined} class="min-w-0 flex-1 truncate text-start text-sm leading-5 text-muted-foreground">{title}</Text>
        {atEnd ? controls : null}
      </View>
    );
  };
}

export function ContextWindowLayout(props: ContextWindowLayoutProps) {
  const insets = safeAreaInsets();
  const centerZone = memo(() => {
    const key = normalizeContextPanelDirectoryKey(props.effectiveDirectory ?? "");
    const { contextPanelByDirectory, contextSurfaceZones } = track(useUIStore);
    const panel = key ? contextPanelByDirectory[key] : undefined;
    return (props.renderPanel ? ["bottom", "right", "left"] as const : ["bottom"] as const)
      .find((zone) => isZoneShown(panel, contextSurfaceZones, zone));
  });
  effect(() => props.connectWindow?.() ?? undefined);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const horizontalRail = () => props.renderPanel && railDockOf(props.rail?.contextSurfaceZones ?? {}) === "bottom";
  const panel = (zone: ContextZone, variant: "center" | "side") => props.renderPanel
    ? props.renderPanel(zone, variant)
    : <ContextPanel {...props.panels?.[zone]} zone={zone} variant={variant} />;
  const zoneDrag = createZoneDragSurface({ centre: true });
  const zoneDrop = () => props.zoneDrop ?? zoneDrag.overlay;
  const content = () => (
    <ZoneDragContext.Provider value={zoneDrag}>
    <ProjectActionsProvider {...props.projectActions}>
      <View testID={props.testID} class="relative h-full min-h-0 w-full flex-col bg-background" style={{ direction: direction(), paddingTop: insets().top, paddingBottom: insets().bottom }}>
        <ThemeBackdrop />
        {props.desktop ? <ContextWindowHeader desktop={props.desktop} followedSessionTitle={props.followedSessionTitle} effectiveDirectory={props.effectiveDirectory} windowControls={props.windowControls} testID={props.testID} /> : null}
        <View testID={id("workspace")} class={`relative min-h-0 flex-1 overflow-hidden ${horizontalRail() ? "flex-col" : "flex-row"} ${props.desktop ? "" : "pt-2"}`}>
          <View ref={zoneDrag.setRow} class="relative min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
            {centerZone() === "left" ? null : panel("left", "side")}
            <View class="relative min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
              <View ref={zoneDrag.setChat} testID={id("center")} class="relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                {panel(centerZone() ?? "bottom", "center")}
                {centerZone() ? null : (
                  <View testID={id("empty")} class="pointer-events-none absolute inset-0 z-10 items-center justify-center px-6">
                    <Text class="text-center text-sm leading-5 text-muted-foreground">{t("contextPanel.window.empty")}</Text>
                  </View>
                )}
              </View>
              {centerZone() === "right" ? null : panel("right", "side")}
              {props.paneOwner}
              {!props.renderPanel || props.panes ? <ContextSurfacePanes {...(props.panes ?? {})} /> : null}
              <ZoneDropOverlay drag={zoneDrop().drag} hovered={zoneDrop().hovered} pointer={zoneDrop().pointer} inContextWindow />
            </View>
          </View>
          <View>
            <ErrorBoundary><ContextPanelRail {...props.rail} inContextWindow /></ErrorBoundary>
          </View>
          <ErrorBoundary><GuestHosts {...(props.guests ?? {})} /></ErrorBoundary>
        </View>
      </View>
    </ProjectActionsProvider>
    </ZoneDragContext.Provider>
  );
  return props.withWindowProviders ? props.withWindowProviders(content()) : content;
}
