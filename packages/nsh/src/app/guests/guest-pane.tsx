import { isGuestActive } from "@/lib/guests/capabilities";
import { isGuestInFolders, useGuestScopeStore } from "@/lib/guests/folders";
import { useGuestsStore } from "@/lib/guests/store";
import { machinePluginOf, pluginIdFromMode, type PluginContextPanelMode } from "@/lib/surfaces/modes";

import { memo, select } from "../../state/bind";
import { getRuntimeKey } from "../../state/runtime-switch";
import { PluginPane } from "../../ui/plugin-pane";
import { GuestSurfaceViewer } from "./guest-surface-viewer";

export function GuestPane(props: { mode: PluginContextPanelMode; active: boolean; panelOpen?: boolean; testID?: string }) {
  const guest = select(useGuestsStore, (state) => machinePluginOf(props.mode) ? undefined : state.guests.find((entry) => entry.id === pluginIdFromMode(props.mode)));
  const catalogCurrent = select(useGuestsStore, (state) => state.status === "ready" && state.runtimeKey === getRuntimeKey());
  const paths = select(useGuestScopeStore, (state) => state.paths);
  const mayView = memo(() => {
    if (!props.active || !catalogCurrent()) return false;
    const current = guest();
    return current?.service?.surface === true && current.service.granted && isGuestActive(current) && isGuestInFolders(current, paths());
  });
  return () => {
    const current = guest();
    if (current?.entry) return <PluginPane mode={props.mode} visible={props.active} panelOpen={props.panelOpen} isActive={() => props.active} testID={props.testID} />;
    if (current && mayView()) {
      return <GuestSurfaceViewer
        mode={props.mode}
        guestId={current.id}
        installation={JSON.stringify([current.storageId, current.version, current.revision])}
        mayView={mayView}
        testID={props.testID}
      />;
    }
    return null;
  };
}
