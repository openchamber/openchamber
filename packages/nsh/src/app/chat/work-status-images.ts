import { effect, untracked } from "nsh";
import type { Accessor } from "nsh";

import { loadMessageImageBlob } from "@/components/chat/markdown/markdownImageAssets";
import { useSessionImages } from "@/hooks/useSessionImages";
import { directoryKeyOn, locationOf, routesToUpstream, upstreamKeyOf } from "@/lib/locations/location";
import type { SessionImage } from "@/lib/opencode/session-images";
import { isFilePathWithinDirectory } from "@/lib/path-utils";
import { readAssetBlob } from "@/lib/runtime-asset";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useUIStore } from "@/stores/useUIStore";

import { requestMessageFocus } from "../../chat/message-focus";
import { memo } from "../../state/bind";
import { streamReconnects } from "../../state/connection-bridge";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { ToolOutputDialog } from "../../ui/tool-output-dialog";
import type { WorkStatusGallery, WorkStatusPicture } from "../../ui/work-status-images";
import { downloadImage } from "../composer/attachment-preview";

const MAX_BYTES = 50 * 1024 * 1024;

type ImageScope = {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  visible: Accessor<boolean>;
  hasSources: Accessor<boolean>;
  revert: Accessor<string | undefined>;
};

function pictureOf(image: SessionImage, directory: string, sessionId: string): WorkStatusPicture {
  const current = captureRuntimeInstance();
  const { source } = image;
  return {
    url: `session-image:${image.id}:${image.updated}`,
    filename: image.name,
    mimeType: image.mime,
    size: image.bytes,
    protected: true,
    messageId: image.messageId,
    load: async (signal = new AbortController().signal) => {
      signal.throwIfAborted();
      if (!current()) throw new DOMException("Runtime changed", "AbortError");
      if (source.kind === "bytes") return source.load(signal);
      const path = directoryKeyOn(locationOf(directory), source.path);
      if (!routesToUpstream(path, upstreamKeyOf(directory))) throw new Error("Wrong image location");
      if (!isFilePathWithinDirectory(path, directory)) {
        return loadMessageImageBlob({ source: source.reference ?? source.path, sessionId, directory, messageId: image.messageId, signal });
      }
      const response = await runtimeFetch("/api/fs/raw", { directory, query: { directory, path }, signal });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Image unavailable");
      return readAssetBlob(response, MAX_BYTES, signal);
    },
  };
}

export function createWorkStatusImageGallery(scope: ImageScope): Accessor<WorkStatusGallery | undefined> {
  const images = useHook(() => {
    const contextOpen = useUIStore((state) => state.workStatusExpandedSections["context-sources"] === true);
    return useSessionImages(scope.sessionId(), scope.directory(), scope.visible() && (contextOpen || !scope.hasSources()), contextOpen, scope.revert());
  });
  let seen = untracked(streamReconnects);
  effect(() => {
    const now = streamReconnects();
    if (now === seen) return;
    seen = now;
    untracked(() => images().refresh());
  });

  const list = memo(() => images().images);
  const pictures = memo(() => {
    const sessionId = scope.sessionId();
    const directory = scope.directory();
    return sessionId && directory ? list().map((image) => pictureOf(image, directory, sessionId)) : [];
  });
  return () => {
    const { owner, count, expanded, failed, refresh, toggle } = images();
    if (!scope.visible() || !scope.sessionId() || !scope.directory() || count === 0) return undefined;
    return {
      owner, count, expanded, failed, refresh, toggle, downloadImage,
      Viewer: ToolOutputDialog,
      pictures: pictures(),
      onReveal: (messageId) => {
        const sessionId = untracked(scope.sessionId);
        if (sessionId) requestMessageFocus(sessionId, messageId);
      },
    };
  };
}
