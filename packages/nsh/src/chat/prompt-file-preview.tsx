import { platform, signal } from "nsh";
import { Transcript as NativeTranscript, type PartShell } from "openchamber-native";

import type { ToolPopupContent } from "@/components/chat/message/types";
import { findAttachmentPart, getIssueLinkKind, isTextLikeFile, resolveAttachmentOpenTarget } from "@/lib/messages/attachmentPreview";
import { getDirectoryForFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

import { downloadImage } from "../app/composer/attachment-preview";
import { phoneSurface } from "../host/phone-surface";
import type { FilePart } from "../ui/file-attachment";
import { useMobileAppActions } from "../ui/mobile-app-scope";
import { ToolOutputDialog } from "../ui/tool-output-dialog";
import { isPendingPrompt, pendingFile } from "./pending-prompts";

export type OpenPromptFile = (file: PartShell, files: readonly PartShell[]) => void;

const isPicture = ({ mime }: PartShell) => (mime ?? "").startsWith("image/");

export const userFilePart = (file: PartShell): FilePart => {
  const { id, messageId, target, mime, size, url } = file;
  return {
    type: "file", id, filename: target ?? "File", mime: mime || "application/octet-stream",
    size: isPendingPrompt(messageId) ? undefined : size,
    url: url ?? (isPicture(file) ? pendingFile(id) : null) ?? undefined,
  };
};

export const promptFileNamed = (filename: string, files: readonly PartShell[]): PartShell | undefined => {
  const id = findAttachmentPart(filename, files.map(userFilePart))?.id;
  return files.find((file) => file.id === id);
};

export function canOpenPromptFile(file: PartShell): boolean {
  const part = userFilePart(file);
  if (part.url) return resolveAttachmentOpenTarget(part, [part]) !== null;
  return (file.size > 0 || Boolean(pendingFile(file.id))) && getIssueLinkKind(part) === null && (isPicture(file) || isTextLikeFile(part) || (part.mime === "application/pdf" && (platform.os === "web" || platform.os === "macos")));
}

export function createPromptFilePreview(directory: () => string) {
  const mobileActions = useMobileAppActions();
  const popup = signal<ToolPopupContent | null>(null);

  const open: OpenPromptFile = (file, files) => {
    const shown = isPicture(file) ? files.filter(isPicture) : [file];
    const parts = shown.map(userFilePart).map((part) => ({ ...part, url: part.url ?? pendingFile(part.id ?? "") ?? NativeTranscript.fileUrl(part.id ?? "") ?? undefined }));
    const target = resolveAttachmentOpenTarget(parts.find((part) => part.id === file.id), parts);
    if (target?.kind === "popup") {
      popup.set(target.popup);
    } else if (target?.kind === "file") {
      const root = directory();
      useUIStore.getState().openContextFile(root || getDirectoryForFilePath(root, target.path), target.path);
      mobileActions()?.openFiles();
    }
  };

  const view = () => {
    const shown = popup();
    return shown && (
      <ToolOutputDialog downloadImage={downloadImage} popup={shown} onOpenChange={(isOpen: boolean) => popup.update((now) => now && { ...now, open: isOpen })}
        isMobile={phoneSurface()} testID="prompt-file-preview" />
    );
  };

  return { open, view, close: () => popup.set(null) };
}
