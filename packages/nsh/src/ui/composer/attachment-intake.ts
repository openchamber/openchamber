import { formatFileSize } from "@/lib/fileSize";
import { HeicConversionError, isDocumentAttachmentFilename, prepareAttachmentFiles } from "@/sync/attachment-files";

import { t } from "../../lib/i18n";
import { mimeTypeOf, type IncomingFile } from "./attachments";

export const MAX_INLINE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

export type Intake = { files: IncomingFile[]; error?: string; asPath?: string };

export const isDocument = (file: Pick<IncomingFile, "name">) => isDocumentAttachmentFilename(file.name);

export const tooLargeMessage = (name: string, size = MAX_ATTACHMENT_BYTES + 1) => size > MAX_ATTACHMENT_BYTES
  ? t("chat.fileAttachment.toast.overSendLimit", { name, size: formatFileSize(MAX_ATTACHMENT_BYTES) })
  : t("chat.fileAttachment.toast.tooLarge", { name, size: formatFileSize(MAX_INLINE_ATTACHMENT_BYTES) });

export type SaveMode = "instead" | "alongside" | "attach";

let nextDocument = 1;
const pictureNamesGiven = new Set<string>();

export function intakeFile(incoming: IncomingFile, reserved: readonly string[], save: SaveMode): Intake | Promise<Intake> {
  const { file } = incoming;
  const held = (): Intake => incoming.size > MAX_ATTACHMENT_BYTES
    ? { files: [], error: tooLargeMessage(incoming.name, incoming.size) }
    : { files: [{ ...incoming, saveOnSend: true }] };
  if (save === "instead") return held();
  if (incoming.size > MAX_INLINE_ATTACHMENT_BYTES) return save === "alongside" ? held() : { files: [], error: tooLargeMessage(incoming.name, incoming.size) };
  if (!file) return { files: [incoming] };
  const saveCopyOnSend = save === "alongside" || undefined;

  const landed = (prepared: { file: File; mimeType: string }[] | undefined): Intake => {
    if (!prepared || prepared.length === 0) {
      if (isDocument(incoming)) return { ...held(), asPath: incoming.name };
      if (/\.(har|ipynb)$/i.test(incoming.name)) return { files: [], error: t("chat.chatInput.toast.attachFileFailed") };
      return { files: [{ ...incoming, saveCopyOnSend }] };
    }
    for (const part of prepared.slice(1)) pictureNamesGiven.add(part.file.name);
    const documentId = prepared.length > 1 ? nextDocument++ : undefined;
    return {
      files: prepared.map((part) => ({ name: part.file.name, mimeType: part.mimeType, size: part.file.size, file: part.file, documentId, saveCopyOnSend })),
    };
  };
  const failed = (unreadablePicture: boolean): Intake => unreadablePicture
    ? held()
    : { files: [], error: t("chat.chatInput.toast.attachFileFailed") };
  try {
    const source = file.name === incoming.name && file.type ? file : new File([file], incoming.name, { type: file.type || mimeTypeOf(incoming.name) });
    const prepared = prepareAttachmentFiles(source, [...reserved, ...pictureNamesGiven]);
    return prepared instanceof Promise ? prepared.then(landed, (error) => failed(error instanceof HeicConversionError)) : landed(prepared);
  } catch (error) {
    return failed(error instanceof HeicConversionError);
  }
}
