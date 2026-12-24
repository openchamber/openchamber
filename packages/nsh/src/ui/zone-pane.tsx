import { context, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import type { ContextZone } from "@/lib/workspace/zones";

import { MovablePane } from "./movable-pane";
import { PauseClock } from "./pause-clock";

export const DockedPanelSurfaceContext = context(false);
export const ZoneInteractiveContext = context<Accessor<boolean>>(() => true);
export const ZoneClosingContext = context<Accessor<boolean>>(() => false);
export const PaneZoneContext = context<Accessor<ContextZone | null>>(() => null);
const ZoneInertContext = context<Accessor<boolean>>(() => false);

export const useZoneInteractive = () => ZoneInteractiveContext()();
export const useZoneInert = () => ZoneInertContext()();

export type ZonePaneProps = {
  zone: ContextZone;
  isOpen: boolean;
  interactive: boolean;
  hidden: boolean;
  active?: boolean;
  className?: string;
  inert?: boolean;
  children: JSX.Element;
  testID?: string;
};

export function ZonePane(props: ZonePaneProps) {
  const parentInert = ZoneInertContext();
  const inert = () => parentInert() || props.inert === true;
  const classes = () => /(?:^|\s)flex(?:\s|$)/.test(props.className ?? "")
    ? `flex-row ${props.className}`
    : props.className;

  return (
    <MovablePane zone={props.zone}>
      <View
        testID={props.testID}
        class={classes()}
        style={inert() ? { pointerEvents: "none" } : undefined}
        accessibilityElementsHidden={inert()}
        disabled={inert() || undefined}
      >
        <DockedPanelSurfaceContext.Provider value={true}>
          <ZoneInteractiveContext.Provider value={() => props.interactive}>
            <ZoneClosingContext.Provider value={() => (props.active ?? true) && !props.isOpen && !props.hidden}>
              <ZoneInertContext.Provider value={inert}>
                <PauseClock paused={!props.isOpen || props.hidden}>{props.children}</PauseClock>
              </ZoneInertContext.Provider>
            </ZoneClosingContext.Provider>
          </ZoneInteractiveContext.Provider>
        </DockedPanelSurfaceContext.Provider>
      </View>
    </MovablePane>
  );
}
