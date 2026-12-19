import type { PromptAttachment } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import { PATH_NOTE_MEDIA_TYPE, savedFileNoteText } from "@/sync/attachment-files";

import { t } from "../../lib/i18n";
import { promptAttachment } from "../../sources/live-source";
import { dataUrlOf, type Attachment } from "../../ui/composer/attachments";

async function savedCopyNote({ filename, bytes }: PromptAttachment, directory: string | null, isCurrentRuntime: () => boolean): Promise<PromptAttachment> {
  const [saved] = await opencodeClient.writeOpenCodeTempFiles(directory, [{ filename, bytes }], { isCurrentRuntime }).catch((error: Error) => {
    if (!isCurrentRuntime()) throw error;
    console.warn("[composer] an attachment was not saved", error);
    return [];
  });
  if (!saved || !("path" in saved)) throw new Error(t("chat.chatInput.toast.imageCopySaveFailed", { files: filename }));
  const note = new TextEncoder().encode(savedFileNoteText(filename, saved.path, "The same file is attached to this message."));
  return { filename, mime: "text/plain", size: note.length, bytes: new Uint8Array(), restoredUrl: dataUrlOf(PATH_NOTE_MEDIA_TYPE, note) };
}

export async function promptFiles(attachments: readonly Attachment[], directory: string | Promise<string>, isCurrentRuntime: () => boolean): Promise<PromptAttachment[]> {
  const files = await Promise.all(attachments.map(async (attachment) => {
    const file = await promptAttachment(attachment);
    if (!attachment.saveCopyOnSend) return [file];
    return [file, await savedCopyNote(file, (await directory) || null, isCurrentRuntime)];
  }));
  return files.flat();
}
