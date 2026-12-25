import { untracked } from "nsh";

import { useFolderMissing } from "@/components/session/sidebar/projects/useProjectFolderMissing";
import { probeFolder } from "@/lib/locations/folderPresence";
import { locationOf } from "@/lib/locations/location";
import { opencodeClient } from "@/lib/opencode/client";
import { isLocationNotFoundError } from "@/lib/opencode/location-errors";

import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { SessionFolderMissingRow } from "../../ui/session-folder-missing-row";
import { folderGoneMove } from "./folder-gone-move";
import { reportSendFailure } from "./send-failure";

const probeSessionLocation = (directory: string) => (
  locationOf(directory).kind === "node" ? probeFolder(directory) : opencodeClient.getLocationAvailability(directory)
);

function MissingFolderRow(props: { sessionId: string; directory: string; busy: boolean }) {
  const move = folderGoneMove(props);
  return (
    <SessionFolderMissingRow testID="composer-folder-missing" sessionId={props.sessionId} directory={props.directory}
      busy={props.busy} machineName={move.machineName()} moveHost={move.host} />
  );
}

export function createSessionFolder(directory: () => string | null) {
  const folder = useHook(() => {
    const current = directory();
    return useFolderMissing(current && locationOf(current).kind !== "space" ? current : undefined, probeSessionLocation);
  });
  const lost = memo(() => (folder().missing ? directory() : null));
  return {
    sendFailureReporter() {
      const { tracked, markMissing } = untracked(folder);
      return (error: Error, hasAttachments: boolean) => {
        if (tracked && isLocationNotFoundError(error)) markMissing();
        else reportSendFailure(error, hasAttachments);
      };
    },
    holdsSend(): boolean {
      const { missing, confirmed, clearSendMark, recheck } = folder();
      if (!missing) return false;
      if (confirmed) recheck();
      else clearSendMark();
      return confirmed;
    },
    missing: (sessionId: string | null) => Boolean(lost() && sessionId),
    row: (sessionId: string | null, busy: () => boolean) => {
      const current = lost();
      return sessionId && current
        ? <MissingFolderRow sessionId={sessionId} directory={current} busy={busy()} />
        : null;
    },
  };
}
