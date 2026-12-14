import { platform, Text } from "nsh";

import type { FilesAPI } from "@/lib/api/files-api";
import { t } from "../lib/i18n";
import { ContextMenuItem } from "./context-menu";
import { Icon } from "./icon";
import { toast } from "./toast";

type RevealLabelKey = "common.revealPath.finder" | "common.revealPath.fileExplorer" | "common.revealPath.fileManager";

const platformRevealLabelKey: RevealLabelKey = platform.os === "macos" || platform.os === "ios"
  ? "common.revealPath.finder"
  : platform.os === "windows" ? "common.revealPath.fileExplorer" : "common.revealPath.fileManager";

export type ContextPanelRevealMenuItemProps = {
  filePath: string;
  directory: string;
  revealPath?: FilesAPI["revealPath"];
  isBrowserClient?: boolean;
  foreignDisk?: boolean;
  revealLabelKey?: RevealLabelKey;
  testID?: string;
};

export function ContextPanelRevealMenuItem(props: ContextPanelRevealMenuItemProps) {
  const available = () => Boolean(props.revealPath) && !props.isBrowserClient && !props.foreignDisk;
  const label = () => t(props.revealLabelKey ?? platformRevealLabelKey);
  const reveal = () => {
    if (!available()) return;
    void props.revealPath?.(props.filePath).catch(() => {
      toast.error(t("sidebarFilesTree.toast.revealFailed"));
    });
  };
  return () => (
    available() ? (
      <ContextMenuItem testID={props.testID} accessibilityLabel={label()} onSelect={reveal}>
        <Icon name="folder-received" class="me-2 size-4 text-muted-foreground" />
        <Text class="shrink">{label()}</Text>
      </ContextMenuItem>
    ) : null
  );
}
