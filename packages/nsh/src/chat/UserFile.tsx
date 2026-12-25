import { View } from "nsh";
import { PartImage } from "openchamber-native";
import type { PartShell } from "openchamber-native";

import { getIssueLinkKind, resolveAttachmentOpenTarget } from "@/lib/messages/attachmentPreview";

import { MessageFilesDisplay } from "../ui/file-attachment";
import { pendingPicture } from "./pending-prompts";
import { canOpenPromptFile, userFilePart } from "./prompt-file-preview";

const LARGEST_PICTURE = 4 * 1024 * 1024;

export function UserFile(props: { file: () => PartShell; onOpen: () => void }) {
  const name = () => props.file().target ?? "File";
  const pictured = () => {
    const { id, mime, url, size } = props.file();
    return (mime ?? "").startsWith("image/") && !url && pendingPicture(id) === undefined && size > 0 && size <= LARGEST_PICTURE;
  };
  return (
    <View testID={`message-file-${name()}`}>
      <MessageFilesDisplay
        files={[userFilePart(props.file())]}
        compact
        compactTilesOnly
        thumbnail={pictured() ? () => <PartImage partId={props.file().id} /> : undefined}
        describeAttachment={(file) => ({
          name: name(),
          issueLinkKind: getIssueLinkKind(file),
          openTarget: resolveAttachmentOpenTarget(file, [file]) ?? (canOpenPromptFile(props.file()) ? { kind: "file", path: name() } : null),
        })}
        onShowPopup={props.onOpen}
        openAttachment={props.onOpen}
        testID={`message-file-${name()}`}
      />
    </View>
  );
}
