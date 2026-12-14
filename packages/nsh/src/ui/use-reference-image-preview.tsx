import { effect, keymap, signal } from "nsh";

import type { ToolPopupContent } from "@/components/chat/message/types";

import ToolOutputDialog from "./tool-output-dialog";

export type ReferencePreviewImage = {
  src: string;
  currentSrc?: string;
  alt: string;
  inMarkdown: boolean;
  linked?: boolean;
  ariaHidden?: boolean;
  complete: boolean;
  naturalWidth: number;
};

type ImageGallery = NonNullable<ToolPopupContent["image"]>;

const isPreviewable = (image: ReferencePreviewImage): boolean =>
  image.inMarkdown && !image.linked && !image.ariaHidden && image.complete && image.naturalWidth > 0;

export function imageGalleryAt(target: ReferencePreviewImage | null, scope: readonly ReferencePreviewImage[]): ImageGallery | null {
  if (!target || !isPreviewable(target)) return null;
  const images = scope.filter(isPreviewable);
  const index = images.indexOf(target);
  if (index === -1) return null;
  const gallery = images.map((image) => ({
    url: image.currentSrc || image.src,
    filename: image.alt.trim() || undefined,
  }));
  return { ...gallery[index], gallery, index };
}

export type ReferenceImagePreviewOptions = {
  isMobile?: boolean;
};

export function useReferenceImagePreview(options: ReferenceImagePreviewOptions = {}) {
  const popup = signal<ToolPopupContent>({ open: false, title: "", content: "" });
  const mounted = signal(false);
  const isOpen = () => popup().open;
  const onOpenChange = (open: boolean) => {
    const previous = popup();
    if (previous.open !== open) popup.set({ ...previous, open });
  };

  effect(() => {
    if (isOpen()) {
      return keymap.bind("escape", () => onOpenChange(false), { when: "always", overFocused: true });
    }
  });

  const onClick = (target: ReferencePreviewImage | null, scope: readonly ReferencePreviewImage[]): boolean => {
    const image = imageGalleryAt(target, scope);
    if (!image) return false;
    popup.set({ open: true, title: image.filename ?? "", content: "", image });
    mounted.set(true);
    return true;
  };

  const viewer = () => mounted()
    ? <ToolOutputDialog popup={popup()} onOpenChange={onOpenChange} isMobile={options.isMobile ?? false} />
    : null;

  return { onClick, viewer, isOpen };
}
