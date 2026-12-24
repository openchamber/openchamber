import { isShellAction, permissionSummaryMetadataSchema, summarizePermission } from "@/components/chat/permissionSummary";
import type { PermissionRequest } from "@/lib/opencode/model";

import type { PermissionRequestContentProps } from "./permission-card";

export function permissionContentOf(
  permission: PermissionRequest,
  sourceCommand?: string,
): Pick<PermissionRequestContentProps, "summary" | "isShellAction" | "sourceCommand"> {
  const metadata = permission.metadata ?? {};
  return {
    summary: summarizePermission(permission.action, permission.resources, permissionSummaryMetadataSchema.parse(metadata), Object.keys(metadata).length > 0),
    isShellAction: isShellAction(permission.action),
    sourceCommand,
  };
}
