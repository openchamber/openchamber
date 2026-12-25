import { loadMessageImageBlob } from "@/components/chat/markdown/markdownImageAssets";

import { downloadImage } from "../app/composer/attachment-preview";
import { canSaveImages, saveImageFile } from "../host/save-image";
import { dataUrlOf } from "../ui/composer/attachments";
import type { GeneratedImagesSupport } from "../ui/generated-images";

const none = async () => null;

export const callImages: GeneratedImagesSupport = {
  downloadImage: canSaveImages
    ? async ({ path, ...message }) => {
      const blob = await loadMessageImageBlob({ source: path, ...message, signal: new AbortController().signal });
      await saveImageFile(path.split(/[\\/]/).pop() || "image.png", blob);
    }
    : undefined,
  downloadShown: downloadImage,
  mediaReaders: {
    validateDataImage: none,
    readDocumentImage: none,
    prepareAssistantImages: async ({ directory, sessionId, messageId }, sources, signal) => {
      const read = await Promise.all(sources.map(async (source) => {
        const blob = await loadMessageImageBlob({ source, directory, sessionId, messageId, signal }).catch(() => null);
        return blob ? [[source, { src: dataUrlOf(blob.type, new Uint8Array(await blob.arrayBuffer())), load: async () => blob }] as const] : [];
      }));
      return new Map(read.flat());
    },
  },
};
