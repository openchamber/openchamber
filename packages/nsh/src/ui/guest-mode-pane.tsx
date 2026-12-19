import type { PluginContextPanelMode } from "@/lib/surfaces/modes";

import { GuestPane } from "../app/guests";
import { MachineGuestPane } from "../app/guests/machine-guest-pane";
import { guestPaneTarget } from "../app/context-panel/guest-panes";

export function GuestModePane(props: { mode: PluginContextPanelMode; active: boolean; panelOpen?: boolean; testID?: string }) {
  return () => {
    const target = guestPaneTarget(props.mode);
    return target.kind === "machine"
      ? <MachineGuestPane nodeId={target.nodeId} guestId={target.guestId} active={props.active} testID={props.testID} />
      : <GuestPane mode={props.mode} active={props.active} panelOpen={props.panelOpen} testID={props.testID} />;
  };
}
