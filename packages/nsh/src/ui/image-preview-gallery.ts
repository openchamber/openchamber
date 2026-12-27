import { signal } from "nsh";

import type { GalleryItem } from "@/components/chat/message/imagePreviewSource";
import type { ImageView } from "@/components/chat/message/imageViewerMath";
import type { ToolPopupContent } from "@/components/chat/message/types";
import { savedPictureName } from "@/lib/pictureActions";

import { canSaveImages, pictureLoader, saveImageFile } from "../host/save-image";

export const createGalleryPlace = () => {
  let source: ToolPopupContent["image"];
  return {
    index: signal(0),
    view: signal<ImageView | null>(null),
    opens: (image: ToolPopupContent["image"]) => {
      const changed = source !== image;
      source = image;
      return changed;
    },
  };
};

export type ImagePreviewProps = {
  popup: ToolPopupContent;
  place: ReturnType<typeof createGalleryPlace>;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  downloadImage?: (item: GalleryItem) => (() => Promise<void>) | null;
  testID?: string;
};

export const galleryOf = (image: ToolPopupContent["image"]): GalleryItem[] => {
  if (!image) return [];
  const listed = Array.isArray(image.gallery) ? image.gallery.filter((item) => Boolean(item?.url)) : [];
  if (listed.length > 0) return listed;
  return [{ url: image.url, blob: image.blob, mimeType: image.mimeType, filename: image.filename, size: image.size, load: image.load }];
};

export const openedIndex = (image: NonNullable<ToolPopupContent["image"]>, items: readonly GalleryItem[]): number => {
  if (image.index !== undefined && image.index >= 0 && image.index < items.length) return image.index;
  return Math.max(0, items.findIndex((item) => item.url === image.url));
};

const saveLoaded = (item: GalleryItem) => {
  const load = canSaveImages ? pictureLoader(item) : null;
  if (!load) return null;
  return async () => {
    const blob = await load();
    await saveImageFile(savedPictureName(item.filename, blob.type || item.mimeType || ""), blob);
  };
};

export const downloadOf = (item: GalleryItem | undefined, downloadImage: ImagePreviewProps["downloadImage"]) => {
  if (!item) return null;
  return downloadImage ? downloadImage(item) : saveLoaded(item);
};
