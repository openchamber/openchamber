import type { ViewRef } from "nsh";

import type { ToolPopupContent } from "@/components/chat/message/types";
import type { TrackerItemEvent } from "@/components/sourceBoard/openTrackerItem";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { AttachmentOpenTarget } from "@/lib/messages/attachmentPreview";
import { getDirectoryForFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

type NativeShowToolPopup = (content: ToolPopupContent, trigger?: ViewRef) => void;

export type AttachmentNavigation = {
  effectiveDirectory: () => string | undefined;
  openTrackerItem: (url: string, directory: string | undefined, event?: TrackerItemEvent) => void;
  openFiles?: () => void;
};

export function useOpenAttachment(onShowPopup: NativeShowToolPopup | undefined, navigation: AttachmentNavigation) {
  return (target: AttachmentOpenTarget, event?: TrackerItemEvent, trigger?: ViewRef): void => {
    if (target.kind === "popup") {
      onShowPopup?.(target.popup, trigger);
      return;
    }
    const directory = navigation.effectiveDirectory();
    if (target.kind === "external") {
      navigation.openTrackerItem(target.url, directory, event);
      return;
    }
    const editor = getRegisteredRuntimeAPIs()?.editor;
    if (editor) {
      void editor.openFile(target.path);
      return;
    }
    useUIStore.getState().openContextFile(directory || getDirectoryForFilePath(directory, target.path), target.path);
    navigation.openFiles?.();
  };
}
