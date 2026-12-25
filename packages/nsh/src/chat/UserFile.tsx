import { View } from "nsh";
import { PartImage } from "openchamber-native";
import type { PartShell } from "openchamber-native";

import { getIssueLinkKind, resolveAttachmentOpenTarget, type AttachmentOpenTarget } from "@/lib/messages/attachmentPreview";
import { getDirectoryForFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

import { pendingPicture } from "./pending-prompts";
import { MessageFilesDisplay, type FilePart } from "../ui/file-attachment";
import { useMobileAppActions } from "../ui/mobile-app-scope";

export function openUserFile(target: AttachmentOpenTarget | null, directory: string): boolean {
  if (target?.kind !== "file") return false;
  useUIStore.getState().openContextFile(directory || getDirectoryForFilePath(directory, target.path), target.path);
  return true;
}

export const userFilePart = ({ target, mime, size, url }: PartShell): FilePart =>
  ({ type: "file", filename: target ?? "File", mime: mime || "application/octet-stream", size, url: url ?? undefined });

const LARGEST_PICTURE = 4 * 1024 * 1024;

export function UserFile(props: { file: () => PartShell; directory?: () => string }) {
  const mobileActions = useMobileAppActions();
  const name = () => props.file().target ?? "File";
  const sending = () => pendingPicture(props.file().id);
  const shown = (): PartShell => ({ ...props.file(), url: props.file().url ?? sending() ?? undefined });
  const pictured = () => {
    const { mime, url, size } = props.file();
    return (mime ?? "").startsWith("image/") && !url && sending() === undefined && size > 0 && size <= LARGEST_PICTURE;
  };
  const open = (target: AttachmentOpenTarget) => {
    if (openUserFile(target, props.directory?.() ?? "")) mobileActions()?.openFiles();
  };
  return (
    <View testID={`message-file-${name()}`}>
      <MessageFilesDisplay
        files={[userFilePart(shown())]}
        compact
        compactTilesOnly
        thumbnail={pictured() ? () => <PartImage partId={props.file().id} /> : undefined}
        describeAttachment={(file) => ({ name: name(), issueLinkKind: getIssueLinkKind(file), openTarget: resolveAttachmentOpenTarget(file, [file]) })}
        openAttachment={open}
        testID={`message-file-${name()}`}
      />
    </View>
  );
}
