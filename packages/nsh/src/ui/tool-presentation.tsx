import { resolveGuestIconName, resolveGuestToolIcon } from "@/lib/guests/icon";
import type { GuestToolRule } from "@/lib/guests/tool-presentation";
import { opencodeNamespaceTool } from "@/lib/opencode/tools";

import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";

export const TOOL_ICON_CLASS = "h-3.5 w-3.5 shrink-0";

const ICON_NAMES = new Map(Object.entries(icons));

const isIconName = (name: string): name is IconName => ICON_NAMES.has(name);

const NO_ASSET = (path: string) => path;

export type ToolIcon = { icon: string; iconSrc?: string };

export const resolveToolIcon = (
  toolName: string,
  presentation?: GuestToolRule | null,
  authenticatedAsset: (path: string) => string = NO_ASSET,
): ToolIcon => {
  const guestIcon = presentation ? resolveGuestToolIcon(presentation.guestId, presentation.icon, authenticatedAsset) : null;
  return guestIcon ?? { icon: getToolIconName(toolName) };
};

export const getToolIcon = (
  toolName: string,
  presentation?: GuestToolRule | null,
  authenticatedAsset?: (path: string) => string,
  testID?: string,
) => {
  const { icon, iconSrc } = resolveToolIcon(toolName, presentation, authenticatedAsset);
  if (iconSrc) return <GuestIcon testID={testID} icon={resolveGuestIconName(icon)} iconSrc={iconSrc} class={TOOL_ICON_CLASS} />;
  if (!isIconName(icon)) return <GuestIcon testID={testID} icon={resolveGuestIconName(icon)} class={TOOL_ICON_CLASS} />;
  return <Icon testID={testID} name={icon} class={TOOL_ICON_CLASS} />;
};

const getToolIconName = (toolName: string): IconName => {
  const tool = toolName.toLowerCase();
  if (tool === "opencode" || opencodeNamespaceTool(tool)) return "opencode";
  if (tool === "reasoning") return "brain-ai-3";
  if (tool === "image-preview") return "file-image";
  if (tool === "mermaid-preview") return "file-list-2";
  if (tool === "edit" || tool === "patch" || tool === "str_replace" || tool === "str_replace_based_edit_tool") return "pencil";
  if (tool === "write" || tool === "create" || tool === "file_write") return "file-edit";
  if (tool === "read" || tool === "view" || tool === "file_read" || tool === "cat") return "file-text";
  if (tool === "execute") return "braces";
  if (tool === "shell" || tool === "bash" || tool === "cmd" || tool === "terminal" || tool === "shell_command") return "terminal-box";
  if (tool === "ls" || tool === "dir" || tool === "list_files") return "folder-6";
  if (tool === "search" || tool === "grep" || tool === "find" || tool === "ripgrep") return "menu-search";
  if (tool === "glob") return "file-search";
  if (tool === "fetch" || tool === "curl" || tool === "wget" || tool === "webfetch") return "global";
  if (
    tool === "web-search"
    || tool === "websearch"
    || tool === "search_web"
    || tool === "codesearch"
    || tool === "google"
    || tool === "bing"
    || tool === "duckduckgo"
    || tool === "perplexity"
  ) return "global";
  if (tool === "structuredoutput" || tool === "structured_output" || tool === "todowrite") return "list-check-2";
  if (tool === "skill") return "book";
  if (tool === "subagent") return "ai-agent";
  if (tool === "cancel") return "stop";
  if (tool === "openchamber") return "openchamber";
  if (tool === "linear" || tool.startsWith("linear_")) return "linear";
  if (tool === "cloudflare" || tool.startsWith("cloudflare_") || tool === "claudflare" || tool.startsWith("claudflare_")) return "cloudflare";
  if (tool === "openchamber_web") return "global";
  if (tool === "openchamber_schedule") return "calendar-schedule";
  if (tool === "openchamber_notify") return "notification-3";
  if (tool === "openchamber_actions") return "play";
  if (tool === "openchamber_usage") return "bar-chart-2";
  if (tool === "openchamber_render") return "bar-chart-box";
  if (tool === "openchamber_image") return "image";
  if (tool === "openchamber_secret") return "shield-keyhole";
  if (tool === "openchamber_knowledge") return "sticky-note";
  if (tool === "openchamber_memory") return "brain-4";
  if (tool === "openchamber_workflow") return "flow-chart";
  if (tool === "question") return "survey";
  if (tool === "plan_enter") return "file-list-2";
  if (tool === "plan_exit") return "task";
  if (tool.startsWith("git")) return "git-branch";
  return "tools";
};
