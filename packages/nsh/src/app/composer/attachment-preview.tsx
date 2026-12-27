import { signal } from "nsh";

import { imageSaveModeForModel } from "@/components/chat/attachmentCitations";
import type { GalleryItem } from "@/components/chat/message/imagePreviewSource";
import type { ToolPopupContent } from "@/components/chat/message/types";
import { findAttachmentPart, resolveAttachmentOpenTarget } from "@/lib/messages/attachmentPreview";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { openExternal } from "../../host/open";
import { canSaveImages, pictureLoader, saveImageFile } from "../../host/save-image";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { dataUrlOf, type Attachment } from "../../ui/composer/attachments";
import { ToolOutputDialog } from "../../ui/tool-output-dialog";

const CLOSED: ToolPopupContent = { open: false, title: "", content: "" };

export function imageSaveMode(): ReturnType<typeof imageSaveModeForModel> {
  const config = useConfigStore.getState();
  const metadata = config.currentProviderId && config.currentModelId
    ? config.getModelMetadata(config.currentProviderId, config.currentModelId)
    : undefined;
  return imageSaveModeForModel(useUIStore.getState().attachmentSaveMode !== "none", metadata?.modalities?.input);
}

async function partOf(attachment: Attachment): Promise<{ filename: string; mime: string; url: string }> {
  const { filename, mimeType: mime } = attachment;
  if (attachment.restoredFile) return { filename, mime, url: attachment.restoredFile.url };
  const bytes = attachment.text !== undefined
    ? new TextEncoder().encode(attachment.text)
    : new Uint8Array(await attachment.file?.arrayBuffer() ?? new ArrayBuffer(0));
  return { filename, mime, url: dataUrlOf(mime, bytes) };
}

export const downloadImage = (item: GalleryItem) => {
  const load = pictureLoader(item);
  if (!load || !canSaveImages) return null;
  return async () => saveImageFile(item.filename ?? "image.png", await load());
};

export function createAttachmentPreview(options: { attachments: () => Attachment[]; directory: () => string; mobile: boolean }) {
  const popup = signal<ToolPopupContent>(CLOSED);
  const mounted = signal(false);
  let request = 0;

  const openByName = async (name: string) => {
    const current = ++request;
    const isSameRuntime = captureRuntimeInstance();
    const attachments = options.attachments();
    const directory = options.directory();
    const pressed = findAttachmentPart(name, attachments);
    if (!pressed) return;
    const shown = pressed.mimeType.startsWith("image/") ? attachments.filter((file) => file.mimeType.startsWith("image/")) : [pressed];
    const parts = await Promise.all(shown.map(partOf)).catch(() => []);
    if (current !== request || !isSameRuntime()) return;
    const target = resolveAttachmentOpenTarget(findAttachmentPart(name, parts), parts);
    if (target?.kind === "popup") {
      popup.set(target.popup);
      mounted.set(true);
    } else if (target?.kind === "external") {
      openExternal(target.url);
    } else if (target?.kind === "file") {
      useUIStore.getState().openContextFile(directory, target.path);
    }
  };

  return {
    openByName: (name: string) => { void openByName(name); },
    view: () => mounted()
      ? <ToolOutputDialog downloadImage={downloadImage} popup={popup()} onOpenChange={(open: boolean) => popup.update((shown) => ({ ...shown, open }))} isMobile={options.mobile} testID="composer-attachment-preview" />
      : null,
  };
}
