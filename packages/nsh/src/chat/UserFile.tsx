import { Text, View } from "nsh";
import { PartImage } from "openchamber-native";
import type { PartShell } from "openchamber-native";

import { getIssueLinkKind, resolveAttachmentOpenTarget, type AttachmentOpenTarget } from "@/lib/messages/attachmentPreview";
import { getDirectoryForFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

import { MessageFilesDisplay, type FilePart } from "../ui/file-attachment";
import { useMobileAppActions } from "../ui/mobile-app-scope";

export function openUserFile(target: AttachmentOpenTarget | null, directory: string): boolean {
  if (target?.kind !== "file") return false;
  useUIStore.getState().openContextFile(directory || getDirectoryForFilePath(directory, target.path), target.path);
  return true;
}

export const userFilePart = ({ target, mime, size, url }: PartShell): FilePart =>
  ({ type: "file", filename: target ?? "File", mime: mime || "application/octet-stream", size, url: url ?? undefined });

export function UserFile(props: { file: () => PartShell; directory?: () => string }) {
  const mobileActions = useMobileAppActions();
  const name = () => props.file().target ?? "File";
  const pictured = () => (props.file().mime ?? "").startsWith("image/") && !props.file().url;
  const open = (target: AttachmentOpenTarget) => {
    if (openUserFile(target, props.directory?.() ?? "")) mobileActions()?.openFiles();
  };
  return (
    <View testID={`message-file-${name()}`}>
      <If when={pictured()} else={(
        <MessageFilesDisplay
          files={[userFilePart(props.file())]}
          compact
          compactTilesOnly
          describeAttachment={(file) => ({ name: name(), issueLinkKind: getIssueLinkKind(file), openTarget: resolveAttachmentOpenTarget(file, [file]) })}
          openAttachment={open}
          testID={`message-file-${name()}`}
        />
      )}>
        <View class="items-start gap-1">
          <PartImage partId={props.file().id} />
          <Text class="max-w-[128px] text-[12.5px] leading-[17px] text-surface-foreground">{name()}</Text>
        </View>
      </If>
    </View>
  );
}
