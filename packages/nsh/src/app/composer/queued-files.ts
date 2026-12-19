import type { PromptAttachment } from "openchamber-native";

import { INLINE_SERVER_ATTACHMENT_ID_PREFIX } from "@/components/chat/composer/attachments/inlineMentionAttachments";
import { toServerFileUrl } from "@/components/chat/composer/attachments/filePaths";
import { attachmentBasename, attachmentWireName } from "@/lib/attachmentIdentity";
import type { AttachedFile } from "@/stores/types/sessionTypes";
import type { RestoredFile } from "./stop-take-back";
import { withOriginalAttachment } from "@/stores/messageQueueAttachments";

import type { Attachment } from "../../ui/composer/attachments";
import { allocateComposerAttachmentId } from "../../ui/composer/Composer";
import { filePart } from "./send-parts";

const urlOf = (file: AttachedFile) => (file.source === "server" && file.serverPath ? toServerFileUrl(file.serverPath) : file.dataUrl);

export function queuedFile(file: PromptAttachment, mentioned: boolean): AttachedFile {
  return {
    id: `${mentioned ? INLINE_SERVER_ATTACHMENT_ID_PREFIX : "composer-"}${crypto.randomUUID()}`,
    file: new File([new Uint8Array(file.bytes)], file.filename, { type: file.mime }),
    dataUrl: filePart(file).url,
    mimeType: file.mime,
    filename: file.filename,
    size: file.size,
    source: "local",
  };
}

export const promptFile = (file: AttachedFile): PromptAttachment => ({
  filename: attachmentWireName(file), mime: file.mimeType, size: file.size, bytes: new Uint8Array(), restoredUrl: urlOf(file),
});

export const restoredFiles = (files: readonly RestoredFile[]): Attachment[] => files.map((file) => ({
  id: allocateComposerAttachmentId(), filename: attachmentBasename(file.filename), mimeType: file.mimeType, size: 0, source: "pick", restoredFile: file,
}));

export const composerFiles = (files: readonly AttachedFile[]): Attachment[] => files
  .filter((file) => !file.id.startsWith(INLINE_SERVER_ATTACHMENT_ID_PREFIX))
  .map(withOriginalAttachment)
  .map((file) => ({
    id: allocateComposerAttachmentId(),
    filename: file.filename,
    mimeType: file.mimeType,
    size: file.size,
    source: "pick",
    restoredFile: { url: urlOf(file), filename: attachmentWireName(file) },
  }));
