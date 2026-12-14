import { View } from "nsh";

import type { PermissionRequest } from "@/lib/opencode/model";

import { Icon } from "./icon";
import type { IconName } from "./icon";

export function getToolDisplayName(toolName: string): string {
  switch (toolName.toLowerCase()) {
    case "edit":
    case "patch":
    case "str_replace":
    case "str_replace_based_edit_tool":
      return "edit";
    case "write":
    case "create":
    case "file_write":
      return "write";
    case "shell":
    case "bash":
    case "cmd":
    case "terminal":
    case "shell_command":
      return "shell";
    case "webfetch":
    case "fetch":
    case "curl":
    case "wget":
      return "webfetch";
    default:
      return toolName;
  }
}

function getToolIcon(name: string): IconName {
  const tool = name.toLowerCase();
  switch (tool) {
    case "edit":
      return "pencil-ai";
    case "write":
      return "file-edit";
    case "shell":
      return "terminal-box";
    case "webfetch":
      return "global";
    default:
      if (tool === "linear" || tool.startsWith("linear_")) return "linear";
      if (tool === "cloudflare" || tool.startsWith("cloudflare_") || tool === "claudflare" || tool.startsWith("claudflare_")) {
        return "cloudflare";
      }
      return "tools";
  }
}

export function getPermissionToolPresentation(permission: PermissionRequest) {
  const name = getToolDisplayName(permission.action || "unknown");
  return {
    icon: (
      <View accessibilityElementsHidden>
        <Icon name={getToolIcon(name)} class="size-3" />
      </View>
    ),
    name,
  };
}
