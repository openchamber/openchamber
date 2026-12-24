import type { ConversationResultContext } from "@/components/search/conversationResultContext";

import { t } from "../lib/i18n";
import type { SearchMetaItem } from "./conversation-result-row";
import { Icon } from "./icon";
import { TimelineProjectIcon } from "./session-timeline-row-body";

export function conversationContextItems(context: ConversationResultContext): SearchMetaItem[] {
  const items: SearchMetaItem[] = [];
  if (context.machineLabel) {
    items.push({ key: "machine", text: context.machineLabel, dir: "auto", icon: <Icon name="server" class="size-3" />, iconLabel: t("sessions.sidebar.group.machine") });
  }
  if (context.project) {
    items.push({ key: "project", text: context.project.label, dir: "auto", icon: <TimelineProjectIcon project={context.project} label={null} />, iconLabel: t("search.omni.result.context.project") });
  } else if (context.folderLabel) {
    items.push({
      key: "folder", text: context.folderLabel, dir: "auto", icon: <Icon name="folder" class="size-3" />,
      iconLabel: t("search.omni.result.context.folder"), title: context.folderPath ?? undefined,
    });
  }
  if (context.spaceLabel) {
    items.push({ key: "space", text: context.spaceLabel, dir: "auto", icon: <Icon name="instance" class="size-3" />, iconLabel: t("search.omni.result.context.space") });
  } else if (context.branchLabel) {
    items.push({ key: "branch", text: context.branchLabel, dir: "ltr", icon: <Icon name="git-branch" class="size-3" />, iconLabel: t("search.omni.result.context.branch") });
  } else if (context.worktreeFolder) {
    items.push({
      key: "worktree-folder", text: context.worktreeFolder, dir: "ltr", icon: <Icon name="folder" class="size-3" />,
      iconLabel: t("search.omni.result.context.folder"), title: context.worktreePath ?? undefined,
    });
  }
  for (const { key, text, dir, title, priority } of context.extras ?? []) items.push({ key, text, dir, title, priority });
  return items;
}
