import { untracked } from "nsh";

import { useFolderMissing } from "@/components/session/sidebar/projects/useProjectFolderMissing";
import { probeFolder } from "@/lib/locations/folderPresence";
import { locationOf } from "@/lib/locations/location";
import { opencodeClient } from "@/lib/opencode/client";
import { isLocationNotFoundError } from "@/lib/opencode/location-errors";

import { useHook } from "../../state/hooks/use-hook";
import { SessionFolderMissingRow } from "../../ui/session-folder-missing-row";
import { reportSendFailure } from "./send-failure";

const probeSessionLocation = (directory: string) => (
  locationOf(directory).kind === "node" ? probeFolder(directory) : opencodeClient.getLocationAvailability(directory)
);

export function createSessionFolder(directory: () => string | null) {
  const folder = useHook(() => {
    const current = directory();
    return useFolderMissing(current && locationOf(current).kind !== "space" ? current : undefined, probeSessionLocation);
  });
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
    missing: (sessionId: string | null) => Boolean(folder().missing && sessionId && directory()),
    row: (sessionId: string | null, busy: boolean) => {
      const current = directory();
      return folder().missing && sessionId && current
        ? <SessionFolderMissingRow testID="composer-folder-missing" sessionId={sessionId} directory={current} busy={busy} />
        : null;
    },
  };
}
