import { computed, Image, Text, View } from "nsh";

import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { getDraftTargetFolder } from "@/sync/draft-folder-target";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type DraftFolderTargetProps = {
  open?: boolean;
  folderName?: string | null;
  inRow?: boolean;
  testID?: string;
};

export function useDraftFolderName(props: () => Pick<DraftFolderTargetProps, "open" | "folderName">) {
  const draft = select(useSessionUIStore, (state) => state.newSessionDraft);
  const folders = select(useSessionFoldersStore, (state) => state.foldersMap);
  return computed(() => {
    const { open, folderName } = props();
    if (!(open ?? draft().open)) return null;
    return (folderName === undefined ? getDraftTargetFolder(folders(), draft())?.folder.name : folderName) || null;
  });
}

export function DraftFolderTarget(props: DraftFolderTargetProps = {}) {
  const name = useDraftFolderName(() => props);
  return () => {
    const folderName = name();
    if (!folderName) return null;

    const label = t("sessions.sidebar.folderItem.draftDestination", { folderName });
    const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
    return (
      <View
        testID={props.testID}
        class={`max-w-full min-w-0 shrink flex-row items-center gap-1 text-muted-foreground text-[12px] leading-[17px] ${props.inRow ? "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" : "self-start"}`}
        tooltip={<TooltipContent side="bottom" delay={500}><Text>{label}</Text></TooltipContent>}
      >
        <Image src={icons.folder} class="size-3.5 shrink-0 tint-current" testID={id("icon")} accessibilityElementsHidden />
        <Text testID={id("text")} class="min-w-0 shrink truncate">{label}</Text>
      </View>
    );
  };
}
