import { computed, signal, untracked } from "nsh";
import { TextView, type TextViewImage, type TextViewImageContext } from "nsh/base";

import {
  loadMessageImageBlob,
  loadPreparedImageAsDataUrl,
  prepareLocalMarkdownImages,
  resolveMarkdownImageSource,
} from "@/components/chat/markdown/markdownImageAssets";
import type { ToolPopupContent } from "@/components/chat/message/types";

import { downloadImage } from "../app/composer/attachment-preview";
import { phoneSurface } from "../host/phone-surface";
import { createMarkdownMediaOwner } from "../ui/markdown-media-owner";
import { MarkdownImageRow, MarkdownMedia, mediaBlocks } from "../ui/markdown-media-source";
import { IMAGE_ROW, type MediaAsset, type MediaDocument } from "../ui/markdown-renderer-model";
import { ToolOutputDialog } from "../ui/tool-output-dialog";
import type { LiveUiBlocks } from "./live-ui-block";

type ReplyScope = { mode: "assistant"; directory: string; sessionId: string; messageId: string };

async function prepareReplyPictures(scope: ReplyScope, sources: readonly string[], signal: AbortSignal): Promise<ReadonlyMap<string, Promise<MediaAsset | null>>> {
  const prepared = await prepareLocalMarkdownImages({ ...scope, sources, signal });
  const assets = new Map<string, Promise<MediaAsset | null>>();
  for (const [source, picture] of prepared) {
    if (picture.status !== "ready") continue;
    const load = () => loadMessageImageBlob({ ...scope, source, signal: new AbortController().signal });
    assets.set(source, loadPreparedImageAsDataUrl(picture, scope.directory, signal).then((src) => ({ src, load }), () => null));
  }
  return assets;
}

const rowImages = (markdown: string): TextViewImage[] => {
  const row = mediaBlocks(TextView.parse(markdown, { html: false, disclosures: true }).blocks, true, false)?.[0];
  return row?.type === "custom" && row.name === IMAGE_ROW && Array.isArray(row.data) ? row.data : [];
};

export function createReplyPictures(props: {
  partId: () => string;
  reply?: { blocks: LiveUiBlocks; settled: () => boolean };
}) {
  const reply = props.reply;
  const popup = signal<ToolPopupContent>({ open: false, title: "", content: "" });
  const mounted = signal(false);
  const showPopup = (content: ToolPopupContent) => {
    popup.set(content);
    mounted.set(true);
  };
  const scopeKey = computed(() => {
    const directory = reply?.blocks.directory();
    const sessionId = reply?.blocks.sessionId();
    const messageId = reply?.blocks.messageOf(props.partId());
    return directory && sessionId && messageId ? JSON.stringify([directory, sessionId, messageId, props.partId()]) : null;
  });
  const media = computed((): MediaDocument => {
    const key = scopeKey();
    const [directory, sessionId, messageId]: string[] = key ? JSON.parse(key) : [];
    return {
      owner: reply && !key ? null : createMarkdownMediaOwner({
        scope: key ? { mode: "assistant", directory, sessionId, messageId } : { mode: "local" },
        isCurrent: () => scopeKey() === key,
        validateDataImage: async (source, signal) => ({ src: await resolveMarkdownImageSource(source, signal) }),
        prepareAssistantImages: prepareReplyPictures,
        readDocumentImage: async () => null,
      }),
      mode: reply ? "assistant" : "local",
      settled: () => reply?.settled() ?? true,
      onShowPopup: reply ? showPopup : undefined,
      near: () => true,
      reach: () => undefined,
      width: () => 0,
      scheme: () => "light",
    };
  });
  return {
    showPopup,
    image: (image: TextViewImage, context: TextViewImageContext) => () => {
      const current = media();
      return untracked(() => <MarkdownMedia media={current} image={image} linked={Boolean(context.link)} />);
    },
    row: (row: { code: string }) => () => {
      const current = media();
      return untracked(() => <MarkdownImageRow media={current} images={rowImages(row.code)} class="" />);
    },
    viewer: () => mounted() && (
      <ToolOutputDialog
        downloadImage={downloadImage}
        popup={popup()}
        onOpenChange={(open: boolean) => popup.update((now) => ({ ...now, open }))}
        isMobile={phoneSurface()}
        testID="reply-picture-preview"
      />
    ),
  };
}
