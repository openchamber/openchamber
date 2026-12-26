import { signal, View } from "nsh";
import type { ViewRef } from "nsh";
import { GUEST_SURFACE_DOCK_SIZE_MIN } from "@openchamber/sdk";

import type { GuestSurfaceDocking } from "@/lib/guests/surfaces";
import { machinePluginOf, type PluginContextPanelMode } from "@/lib/surfaces/modes";

import { MachineGuestPane } from "../app/guests/machine-guest-pane";
import { cx } from "./class-names";
import { GuestSurfacePane } from "./guest-surface-pane";
import { createSizeTransition, PANEL_EASING } from "./motion/size-transition";
import { PluginPane } from "./plugin-pane";

type PageProps = Omit<Parameters<typeof PluginPane>[0], "mode" | "panelOpen" | "onResize">;
type SurfaceProps = Omit<Parameters<typeof GuestSurfacePane>[0], "mode" | "testID">;

const DOCK_LAYOUT = {
  top: { container: "flex-col", page: "border-b border-border", vertical: true },
  bottom: { container: "flex-col-reverse", page: "border-t border-border", vertical: true },
  left: { container: "flex-row", page: "border-e border-border", vertical: false },
  right: { container: "flex-row-reverse", page: "border-s border-border", vertical: false },
} as const;

function DockedGuestPage(props: { mode: PluginContextPanelMode; docking: GuestSurfaceDocking; panelOpen: boolean; page?: PageProps; testID?: string }) {
  const requested = signal<number | null>(null);
  const size = () => Math.max(GUEST_SURFACE_DOCK_SIZE_MIN, requested() ?? props.docking.size);
  let view: ViewRef | null = null;
  createSizeTransition({ size, view: () => view, duration: 200, bezier: PANEL_EASING });
  return () => {
    const layout = DOCK_LAYOUT[props.docking.dock];
    return (
      <View
        ref={(node) => { view = node; }}
        testID={props.testID}
        class={cx(
          "shrink-0 overflow-hidden",
          layout.vertical ? "max-h-[50%]" : "max-w-[50%]",
          layout.page,
        )}
        style={layout.vertical ? { height: size() } : { width: size() }}
      >
        <PluginPane {...props.page} mode={props.mode} onResize={(next: number | null) => requested.set(next)} panelOpen={props.panelOpen} />
      </View>
    );
  };
}

export type GuestPanelContentProps = {
  mode: PluginContextPanelMode;
  sharedSurface: boolean;
  docking: GuestSurfaceDocking | null;
  panelOpen?: boolean;
  surfaceMounted: boolean;
  page?: PageProps;
  surface?: SurfaceProps;
  testID?: string;
};

export function GuestPanelContent(props: GuestPanelContentProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    const panelOpen = props.panelOpen ?? true;
    const machine = machinePluginOf(props.mode);
    if (machine) return <MachineGuestPane nodeId={machine.nodeId} guestId={machine.guestId} active={panelOpen} testID={props.testID} />;
    if (!props.sharedSurface) return <PluginPane {...props.page} mode={props.mode} panelOpen={panelOpen} testID={props.testID} />;
    const docking = props.docking;
    if (!docking) return props.surfaceMounted ? <GuestSurfacePane {...props.surface} mode={props.mode} testID={props.testID} /> : null;
    return (
      <View testID={props.testID} class={cx("h-full", DOCK_LAYOUT[docking.dock].container)}>
        <DockedGuestPage testID={part("page")} mode={props.mode} docking={docking} panelOpen={panelOpen} page={props.page} />
        <View testID={part("surface")} class="min-h-0 min-w-0 flex-1">
          {props.surfaceMounted ? <GuestSurfacePane {...props.surface} mode={props.mode} testID={part("pane")} /> : null}
        </View>
      </View>
    );
  };
}
