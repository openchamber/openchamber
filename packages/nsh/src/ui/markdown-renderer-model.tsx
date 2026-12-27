import { Text, View } from "nsh";
import type { TextViewImage } from "nsh/base";

import type { ToolPopupContent } from "@/components/chat/message/types";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { createMarkdownMediaOwner } from "./markdown-media-owner";
import { rowTooltip } from "./row-tooltip";
import { Spinner } from "./spinner";

export type MediaOwner = ReturnType<typeof createMarkdownMediaOwner>;
export type MediaAsset = NonNullable<Awaited<ReturnType<MediaOwner["resolve"]>>>;
export type MediaMode = "assistant" | "local" | "document";
export type MediaDocument = {
  owner: MediaOwner | null;
  mode: MediaMode;
  settled: () => boolean;
  onShowPopup?: (content: ToolPopupContent) => void;
  /** Whether the image TextView keys `key` came near the screen; an image with no key (an engine without the visibility patch) counts as near. */
  near: (key: string | undefined) => boolean;
  /** TextView reported image `key` near the screen (`onImageNear`). */
  reach: (key: string) => void;
  /** The document's width in points (0 before its first layout), the screen's scale and the appearance a `<picture>`'s `prefers-color-scheme` reads: what a `srcset` candidate is picked for. */
  width: () => number;
  scheme: () => "light" | "dark";
};
export const remoteMedia = (source: string) => /^(?:https?:)?\/\//i.test(source);
export const incompleteMedia = (source: string) => source === "streamdown:incomplete-image";

export function MediaLabel(props: { source: string; name: string; title?: string; linked: boolean; state?: "loading" | "failed" }) {
  const label = () => (
    <View
      tooltip={rowTooltip(props.state === "failed" ? t("common.image.loadFailed") : props.title)}
      class="flex-row items-center gap-1 pt-0.5 -translate-y-0.5 text-muted-foreground"
    >
      {props.state === "loading"
        ? <Spinner class="size-3.5" />
        : <Icon name={props.state === "failed" ? "error-warning" : "file-image"} class="size-3.5 shrink-0" />}
      <Text class="min-w-0 shrink">{props.name}</Text>
    </View>
  );
  // A remote source outside a link opens on a press, as React's label link does; a linked one is the link's.
  if (!remoteMedia(props.source) || props.linked || /[?&]oc_(?:url|client)_token=/i.test(props.source)) return label();
  return <View role="link" class="text-markdown-link" onPress={() => void openUrl(props.source)}>{label()}</View>;
}

export type MediaSize = { width: number; height: number };
export type MediaProps = {
  media: MediaDocument;
  image: TextViewImage;
  linked: boolean;
  nearKey?: string;
  /** A bare video URL paragraph: a video whatever its name says. */
  video?: boolean;
  /** In a ready image row: the image fills its item, at its aspect ratio. */
  fill?: boolean;
  /** The drawn image's natural size, null once it is gone (React's ImageRowContext report). */
  onSize?: (size: MediaSize | null) => void;
};
// React's MarkdownParagraph in chat: a paragraph of several images and nothing else is a row of them,
// each as wide as its aspect ratio asks once every image has drawn (their heights then match), at most
// 30rem tall, wrapping; until then each draws at its own size, beside the others.
export const IMAGE_ROW = "oc-image-row";
// React's MarkdownParagraph in a document: a paragraph that is only a bare video URL plays it.
export const BARE_VIDEO = "oc-bare-video";
