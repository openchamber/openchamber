import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Icon } from "./icon";

export type FileTreeDropIndicatorProps = {
  uploadTarget: string | null;
  isUploading: boolean;
  uploadTargetLabel: string;
  moveTarget: string | null;
  moveTargetLabel: string;
  testID?: string;
};

export function FileTreeDropIndicator(props: FileTreeDropIndicatorProps) {
  return () => {
    const { uploadTarget, isUploading, uploadTargetLabel, moveTarget, moveTargetLabel, testID } = props;
    if (!uploadTarget && !moveTarget) return null;

    const uploading = Boolean(uploadTarget && isUploading);
    const icon = uploading ? "loader-4" : "folder-received";
    const label = uploadTarget
      ? t(uploading ? "sidebarFilesTree.drop.uploading" : "sidebarFilesTree.drop.target", { path: uploadTargetLabel })
      : t("sidebarFilesTree.drop.moveTarget", { path: moveTargetLabel });

    return (
      <View
        testID={testID}
        class="pointer-events-none absolute start-2 end-2 top-2 z-50 flex-row items-center gap-2 rounded-[7px] border border-primary bg-background/95 px-2 py-1.5 shadow-sm"
      >
        <View
          accessibilityElementsHidden
          testID={testID ? `${testID}-${icon}` : undefined}
          class="size-4 shrink-0"
        >
          <Icon name={icon} class={`size-4 ${uploading ? "animate-spin" : ""}`} />
        </View>
        <Text class="min-w-0 shrink truncate text-start text-[12.5px] leading-[18px] antialiased">{label}</Text>
      </View>
    );
  };
}
