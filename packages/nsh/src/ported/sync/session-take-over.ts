import type { Session } from "@/lib/opencode/model";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { isOperatorChildSession, metadataAfterTakeOver, permissionsAfterTakeOver } from "@/lib/sessionOperatorChild";

import { patchSessionMetadata } from "./session-metadata";

// packages/ui's sync/session-take-over, over ./session-metadata instead of
// sync/session-actions (hot).

export const takeOverSession = async (sessionId: string, directory: string | null): Promise<Session | null> => {
  const runtimeKeyAtClick = getRuntimeKey();
  try {
    const current = await opencodeClient.getSession(sessionId, directory);
    if (getRuntimeKey() !== runtimeKeyAtClick) return null;
    if (!isOperatorChildSession(current)) return current;
    await opencodeClient.setSessionPermissions(sessionId, permissionsAfterTakeOver(current.permissions), directory);
    return await patchSessionMetadata(sessionId, directory, (metadata) => metadataAfterTakeOver(metadata, Date.now()), runtimeKeyAtClick);
  } catch (error) {
    if (getRuntimeKey() !== runtimeKeyAtClick) return null;
    throw error;
  }
};
