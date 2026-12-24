import { effect, signal, untracked } from "nsh";

import { shellCommandOfCall } from "@/components/chat/permissionSummary";
import { opencodeClient } from "@/lib/opencode/client";
import type { PermissionRequest } from "@/lib/opencode/model";

import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";

const keyOf = (permission: PermissionRequest) => JSON.stringify([getRuntimeKey(), permission.sessionID, permission.id]);

export function liveSourceCommands(permissions: () => readonly PermissionRequest[], directory: () => string) {
  const commands = signal<ReadonlyMap<string, string>>(new Map());
  const asked = new Set<string>();
  effect(() => {
    for (const permission of permissions()) {
      const { source } = permission;
      const key = keyOf(permission);
      if (source?.type !== "tool" || asked.has(key)) continue;
      asked.add(key);
      const current = captureRuntimeInstance();
      void opencodeClient.getSessionMessage(permission.sessionID, source.messageID, untracked(directory))
        .then(({ parts }) => {
          const command = shellCommandOfCall(parts, source.id);
          if (!command) asked.delete(key);
          else if (current()) commands.update((known) => new Map(known).set(key, command));
        })
        .catch(() => { asked.delete(key); });
    }
  });
  return (permission: PermissionRequest): string | undefined => commands().get(keyOf(permission));
}
