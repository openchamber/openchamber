import { context } from "nsh";
import { copyToolOutput } from "./clipboard";
import { directoryAction } from "./directory-action";
import { LeadNoteField, LeadProse } from "./lead-fields";
import type { OpenSession } from "./navigation";
import { livePermissionActions } from "./permission";
import { sessionProjectMark } from "./project-icon";

export function liveChatContracts(openSession: OpenSession) {
  return {
    openSession, copyToolOutput, directoryAction, LeadNoteField, LeadProse,
    permissionActions: livePermissionActions(), sessionProjectMark,
  };
}

export const LiveChatContracts = context<ReturnType<typeof liveChatContracts> | null>(null);
