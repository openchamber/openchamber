import { platform } from "nsh";

import { imageLoader, type GalleryItem } from "@/components/chat/message/imagePreviewSource";

import { saveBytes } from "../desktop/save-download";
import { downloadBrowserFile } from "./download";

export const canSaveImages = platform.os !== "ios" && platform.os !== "android";

const BASE64_PICTURE = /^data:([^;,]+);base64,/i;

export function pictureLoader(item: GalleryItem): (() => Promise<Blob>) | null {
  const [head, type] = BASE64_PICTURE.exec(item.url) ?? [];
  if (item.blob || item.load || !head) return imageLoader(item);
  return async () => new Blob([Uint8Array.from(atob(item.url.slice(head.length)), (char) => char.charCodeAt(0))], { type });
}

export async function saveImageFile(filename: string, blob: Blob): Promise<void> {
  if (platform.os === "web") downloadBrowserFile(filename, blob);
  else await saveBytes(filename, new Uint8Array(await blob.arrayBuffer()));
}
