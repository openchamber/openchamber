import { HostRequestError, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type HostMessage } from "@openchamber/sdk";

import { isForegroundShellStopping } from "@/components/chat/message/parts/foregroundShellStop";
import { guestMay, NOT_GRANTED_MESSAGE } from "@/lib/guests/capabilities";
import type { createGuestFrameSubscriptions } from "@/lib/guests/frame-subscriptions";
import type { answerGuestMessage } from "@/lib/guests/host-bridge";
import { observeGuestShells, readGuestShellOutput } from "@/lib/guests/shells";
import type { InstalledGuest } from "@/lib/guests/types";
import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useBackgroundShellsStore } from "@/sync/background-shells";

type ShellEffects = Pick<Parameters<typeof answerGuestMessage>[1], "shellsSubscribe" | "shellsUnsubscribe" | "shellOutput" | "shellStop">;

type ShellFrame = Pick<ReturnType<typeof createGuestFrameSubscriptions>, "subscribeTo" | "unsubscribeFrom"> & {
  currentGuest: () => InstalledGuest | null;
  guest: () => InstalledGuest | null;
  ownsFrame: () => boolean;
  post: (message: HostMessage) => void;
};

export function guestShellEffects(frame: ShellFrame): ShellEffects {
  const requireShells = () => {
    if (!guestMay(frame.currentGuest(), "shells")) throw new HostRequestError("NOT_GRANTED", NOT_GRANTED_MESSAGE);
  };
  return {
    shellsSubscribe: ({ subscriptionId, scope }) => {
      requireShells();
      frame.subscribeTo(subscriptionId, () => observeGuestShells(scope, (snapshot) => {
        if (frame.ownsFrame() && guestMay(frame.guest(), "shells")) frame.post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION,
          type: "shells", payload: { subscriptionId, snapshot } });
      }));
    },
    shellsUnsubscribe: frame.unsubscribeFrom,
    shellOutput: async ({ shellId, cursor, tailBytes }) => {
      requireShells();
      return readGuestShellOutput(shellId, cursor, tailBytes);
    },
    shellStop: async ({ shellId }) => {
      requireShells();
      const shell = useBackgroundShellsStore.getState().byId.get(shellId);
      if (!shell) throw new HostRequestError("NOT_FOUND", "That shell is not running.");
      if (isForegroundShellStopping(shellId)) throw new HostRequestError("HOST_REJECTED", "That shell is already being stopped.");
      const owner = useGlobalSessionsStore.getState().entityById.get(shell.sessionID);
      await opencodeClient.stopBackgroundShells({
        sessionID: shell.sessionID,
        sessionDirectory: owner?.directory ?? shell.directory,
        shells: [{ shellID: shell.id, shellDirectory: shell.directory, command: shell.command }],
      });
      return { stopped: true as const };
    },
  };
}
