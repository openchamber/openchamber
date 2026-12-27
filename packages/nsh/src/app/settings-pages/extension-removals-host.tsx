import { keepSyncedExtension, useSyncRemovals } from "@/hooks/useSyncRemovals";
import { uninstallGuest } from "@/lib/guests/install";

import { useHook } from "../../state/hooks/use-hook";
import { ExtensionRemovals } from "../../ui/extension-removals";

export function ExtensionRemovalsHost(props: { enabled: boolean; testID?: string }) {
  const sync = useHook(() => useSyncRemovals(props.enabled));
  return (
    <ExtensionRemovals
      testID={props.testID}
      enabled={props.enabled}
      removals={sync().removals}
      reload={() => sync().reload()}
      keepSyncedExtension={keepSyncedExtension}
      uninstallGuest={uninstallGuest}
    />
  );
}
