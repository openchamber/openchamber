import type { PressEvent } from "nsh";

import { attachmentTileName } from "@/components/chat/messageAttachmentGrid";
import {
  getIssueLinkKind, getRepositoryIssueLinkProvider, getTrackerItemLinkProvider, resolveAttachmentOpenTarget,
} from "@/lib/messages/attachmentPreview";
import type { FilePart } from "@/lib/opencode/model";
import { readSourceControlProvider } from "@/lib/source-control/providers/registry";

import { MessageFilesDisplay } from "../ui/file-attachment";

export type OpenPromptLink = (url: string, event: PressEvent) => void;

export function LinkCard(props: { link: FilePart; onOpen?: OpenPromptLink }) {
  return (
    <MessageFilesDisplay
      files={[props.link]}
      compact
      compactTilesOnly
      describeAttachment={(file) => ({
        name: attachmentTileName(file),
        issueLinkKind: getIssueLinkKind(file),
        issueProvider: readSourceControlProvider(getRepositoryIssueLinkProvider(file)),
        trackerProvider: getTrackerItemLinkProvider(file),
        openTarget: resolveAttachmentOpenTarget(file, [file]),
      })}
      openAttachment={(_target, event) => props.onOpen?.(props.link.url, event)}
      testID={`message-link-${props.link.id}`}
    />
  );
}
