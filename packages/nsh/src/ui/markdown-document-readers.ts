import { MarkdownMediaOwner } from "@/components/chat/markdown/markdown-media-context";
import { resolveMarkdownImageSource } from "@/components/chat/markdown/markdownImageAssets";
import { resolveMarkdownDocumentReference } from "@/components/views/files/previews/useMarkdownLocalAssets";
import { refreshRuntimeUrlAuthToken } from "@/lib/runtime-auth";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";

import { isForeignNetworkPath } from "./markdown-file-references";
import type { MediaAsset } from "./markdown-renderer-model";
import type { MarkdownMediaReaders } from "./markdown-renderer-impl";

type DocumentAssets = { filePath: string; workspaceRoot: string | null };

async function read(documentAssets: DocumentAssets | undefined, source: string, signal: AbortSignal, video = false): Promise<MediaAsset> {
  if (documentAssets && isForeignNetworkPath(resolveMarkdownDocumentReference(documentAssets.filePath, source), documentAssets.filePath)) {
    throw new Error("Document source is unavailable");
  }
  const owner = new MarkdownMediaOwner({ mode: "document", directory: documentAssets?.workspaceRoot ?? "", documentAssets });
  const release = () => owner.dispose();
  signal.addEventListener("abort", release, { once: true });
  try {
    return { src: await owner.resolve(source, video), release };
  } catch (error) {
    release();
    throw error;
  }
}

async function renewed(source: string): Promise<MediaAsset | null> {
  const resolver = getRuntimeUrlResolver();
  const raw = resolver.api("/api/fs/raw");
  if (!URL.canParse(raw) || !URL.canParse(source, raw)) return null;
  const video = new URL(source, raw);
  if (video.origin !== new URL(raw).origin || video.pathname !== new URL(raw).pathname || !video.searchParams.has("oc_url_token")) return null;
  video.searchParams.delete("oc_url_token");
  await refreshRuntimeUrlAuthToken();
  return resolver === getRuntimeUrlResolver() ? { src: resolver.authenticatedAsset("/api/fs/raw", video.searchParams) } : null;
}

export const documentMediaReaders: MarkdownMediaReaders = {
  validateDataImage: async (source, signal) => ({ src: await resolveMarkdownImageSource(source, signal) }),
  prepareAssistantImages: async () => new Map(),
  readDocumentImage: (scope, source, signal) => read(scope, source, signal),
  resolveLocalVideo: async (scope, source, signal) => (scope.mode === "document" ? read(scope, source, signal, true) : null),
  readProjectUpload: (source, signal) => read(undefined, source, signal),
  refreshRemoteVideo: renewed,
};
