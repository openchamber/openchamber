import { Image, Text, View } from "nsh";

import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { getDraftTargetFolder } from "@/sync/draft-folder-target";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type DraftFolderTargetProps = {
  open?: boolean;
  folderName?: string | null;
  testID?: string;
};

export function DraftFolderTarget(props: DraftFolderTargetProps = {}) {
  return () => {
    const draft = useSessionUIStore((state) => state.newSessionDraft);
    const open = props.open ?? draft.open;
    const liveFolderName = useSessionFoldersStore((state) => getDraftTargetFolder(state.foldersMap, draft)?.folder.name);
    const folderName = props.folderName === undefined ? liveFolderName : props.folderName;
    if (!open || !folderName) return null;

    const label = t("sessions.sidebar.folderItem.draftDestination", { folderName });
    const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
    return (
      <View
        testID={props.testID}
        class="max-w-full min-w-0 shrink self-start flex-row items-center gap-1 text-muted-foreground text-[12px] leading-[17px]"
        tooltip={<TooltipContent side="bottom" delay={500}><Text>{label}</Text></TooltipContent>}
      >
        <Image src={icons.folder} class="size-3.5 shrink-0 tint-current" testID={id("icon")} accessibilityElementsHidden />
        <Text testID={id("text")} class="min-w-0 shrink truncate">{label}</Text>
      </View>
    );
  };
}
