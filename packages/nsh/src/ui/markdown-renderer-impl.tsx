import { cleanup, colorScheme, computed, effect, ErrorBoundary, Image, openUrl, pixelRatio, signal, Text, untracked, Video, View } from "nsh";
import type { JSX, Signal } from "nsh";
import { TextView } from "nsh/base";
import type { MarkdownExtension, TextViewBlock, TextViewClasses, TextViewCodeBlockLinks, TextViewCodePressEvent, TextViewCustomNode, TextViewDocument, TextViewImage, TextViewImageContext, TextViewImageNearEvent, TextViewInline, TextViewLinkPressEvent, TextViewRef } from "nsh/base";

import type { Frontmatter } from "@/components/chat/markdown/frontmatter";
import type { MarkdownDocumentAssets } from "@/components/chat/markdown/MarkdownMediaContext";
import { isBareVideoUrl, isVideoSource, markdownMediaCopySource, markdownMediaFilename } from "@/components/chat/markdown/markdownVideo";
import type { MermaidControls } from "@/components/chat/markdown/MarkdownPresentationContext";
import type { ToolPopupContent } from "@/components/chat/message/types";
import type { EmojiShortcodes } from "@/lib/emoji/shortcodes";
import type { RepositoryLinkContext } from "@/lib/source-control/repositoryLinks";
import type { Theme } from "@/types/theme";
import { fenceUiBlocks } from "@/components/chat/uiBlocks/taggedBlocks";
import type { GuestLinkRule } from "@/lib/guests/links";
import { isInvisibleText } from "@/lib/invisibleText";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import type { Part } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";

import { phoneSurface } from "../host/phone-surface";
import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { FadeInOnReveal } from "./fade-in-on-reveal";
import { FrontmatterProperties } from "./frontmatter-properties";
import { Icon } from "./icon";
import { createMarkdownFileReferences } from "./markdown-file-references";
import { MarkdownFileReferencesContext } from "./markdown-link";
import { createMarkdownMediaOwner } from "./markdown-media-owner";
import { MarkdownMermaid } from "./markdown-mermaid";
import { MarkdownSvg } from "./markdown-svg";
import { MarkdownUiBlock } from "./markdown-ui-block";
import { Spinner } from "./spinner";

/** What the media owner reads from the runtime (`markdownImageAssets`, `runtimeFetch`, the authenticated asset URL in React); the host gives them. */
export type MarkdownMediaReaders = Omit<Parameters<typeof createMarkdownMediaOwner>[0], "scope" | "isCurrent">;

/** What the file references read and do in the runtime (`checkFileReference`, `lookupFilesByName`, `useOpenMarkdownFile` in React); the host gives them. */
export type MarkdownFileReaders = Omit<Parameters<typeof createMarkdownFileReferences>[0], "directory" | "isCurrent">;

export type MarkdownVariant = "assistant" | "tool" | "reasoning";

export type MarkdownRendererProps = {
  content: string;
  part?: Part;
  messageId: string;
  isAnimated?: boolean;
  skipFadeIn?: boolean;
  className?: string;
  isStreaming?: boolean;
  variant?: MarkdownVariant;
  onShowPopup?: (content: ToolPopupContent) => void;
  enableFileReferences?: boolean;
  guestLinks?: readonly GuestLinkRule[] | null;
  directory?: string;
  onLinkPress?: (url: string) => void;
  mediaReaders?: MarkdownMediaReaders;
  fileReaders?: MarkdownFileReaders;
  testID?: string;
};

export type MarkdownContentProps = {
  content: string;
  variant?: MarkdownVariant;
  className?: string;
  /** Replaces the variant's markdown link classes, as React's release notes force links to the primary accent. */
  linkClassName?: string;
  mode?: "streaming" | "static";
  mediaMode?: "assistant" | "local";
  isStreaming?: boolean;
  allowRawHtml?: boolean;
  singleTilde?: boolean;
  directory?: string;
  settled?: boolean;
  sessionId?: string;
  messageId?: string;
  enableFileReferences?: boolean;
  disableLinkSafety?: boolean;
  tableWidthScope?: string;
  loopbackPreview?: boolean;
  documentAssets?: MarkdownDocumentAssets;
  onShowPopup?: (content: ToolPopupContent) => void;
  mermaidControls?: MermaidControls;
  purpose?: "copy" | "image";
  chatTableExpansion?: boolean;
  theme?: Theme;
  preparedHighlights?: ReadonlyMap<string, ReadonlyMap<string, unknown>>;
  onExportCode?: (source: string, language: string) => void;
  repositoryLinks?: RepositoryLinkContext | null;
  emojiShortcodes?: EmojiShortcodes | null;
  windowed?: boolean;
  uiBlocks?: boolean;
  svgFences?: boolean;
  literalText?: boolean;
  guestLinks?: readonly GuestLinkRule[] | null;
  onLinkPress?: (url: string) => void;
  /** The runtime reads behind the document's images and videos. Absent: remote images in a document and local-mode sources draw as they are; chat images and local files show their label. */
  mediaReaders?: MarkdownMediaReaders;
  /** The runtime side of file references in links. Absent: links open as links, no file opens in the app. */
  fileReaders?: MarkdownFileReaders;
  testID?: string;
};

export type SimpleMarkdownRendererProps = Omit<
  MarkdownContentProps,
  "directory" | "mode" | "mediaMode" | "isStreaming" | "settled" | "purpose" | "preparedHighlights" | "onExportCode"
> & {
  frontmatter?: "hide" | "properties";
  directory?: string | null;
  hostsDiagramPreview?: boolean;
  parsedFrontmatter?: { frontmatter: Frontmatter | null; body: string };
};

// TextView's own block gap is 11.25px (0.75 of its 15pt text); React's
// .markdown-content leaves 10.4px, set on the root below. Headings need 20px
// above them.
const HEADING = "font-semibold text-foreground mt-[9.6px] first:mt-0";

const BLOCK_SPACING = "my-[10.4px] first:mt-0 last:mb-0";

const PROSE = {
  assistant: "text-[14px] leading-[23px]",
  tool: "text-[12.5px] leading-[20px]",
  reasoning: "text-[12.5px] leading-[20px]",
} satisfies Record<MarkdownVariant, string>;

// React's mobile.css raises the markdown body to 1rem/1.625 on a phone (typography-markdown on the
// leading-relaxed wrapper); the list marker follows the row's own colour (li::marker: currentColor).
const PROSE_PHONE = {
  assistant: "text-[16px] leading-[26px]",
  tool: "text-[12.5px] leading-[20px]",
  reasoning: "text-[12.5px] leading-[20px]",
} satisfies Record<MarkdownVariant, string>;

const PROSE_COLOR = {
  assistant: "text-markdown-prose",
  tool: "text-markdown-prose",
  reasoning: "text-surface-muted-foreground",
} satisfies Record<MarkdownVariant, string>;

const EMPHASIS_COLOR = {
  assistant: { strong: "text-markdown-bold", emphasis: "text-markdown-italic", strikethrough: "text-markdown-strikethrough", link: "text-markdown-link hover:text-markdown-link-hover", quote: "text-markdown-blockquote" },
  tool: { strong: "text-markdown-bold", emphasis: "text-markdown-italic", strikethrough: "text-markdown-strikethrough", link: "text-markdown-link hover:text-markdown-link-hover", quote: "text-markdown-blockquote" },
  reasoning: { strong: "text-surface-muted-foreground", emphasis: "text-surface-muted-foreground", strikethrough: "text-surface-muted-foreground", link: "hover:text-surface-foreground", quote: "" },
} satisfies Record<MarkdownVariant, Record<"strong" | "emphasis" | "strikethrough" | "link" | "quote", string>>;

// React's mobile.css raises --text-code to 0.875rem on a phone, and a code block's line height follows it.
const CODE_BLOCK_TYPE = { desktop: "text-[12px] leading-[23px]", phone: "text-[14px] leading-[26px]" };

function markdownClasses(variant: MarkdownVariant, phone = false, linkClassName?: string): TextViewClasses {
  const tight = variant !== "assistant";
  const codeType = phone ? CODE_BLOCK_TYPE.phone : CODE_BLOCK_TYPE.desktop;
  const color = EMPHASIS_COLOR[variant];
  const heading = variant === "reasoning" ? `${HEADING} text-surface-muted-foreground` : HEADING;
  const prose = phone ? PROSE_PHONE[variant] : PROSE[variant];
  return {
    root: cx("min-w-0 w-full gap-[10.4px]", prose),
    paragraph: cx(PROSE_COLOR[variant], tight && "mb-0"),
    heading1: cx(heading, "text-[20px] leading-[26px] tracking-normal"),
    heading2: cx(heading, "text-[18px] leading-[23.4px] tracking-normal"),
    heading3: cx(heading, "text-[16px] leading-[20.8px] tracking-normal"),
    heading4: cx(heading, "text-[14px] leading-[18.2px] tracking-normal"),
    heading5: cx(heading, "text-[14px] leading-[18.2px] tracking-normal"),
    heading6: cx(heading, "text-[14px] leading-[18.2px] tracking-normal"),
    // React's .markdown-content li + li: 0.25rem, over TextView's 3.75px.
    list: "gap-[4px]",
    listItem: PROSE_COLOR[variant],
    // React paints ::marker with currentColor; the grey token is a desktop-only tone.
    listMarker: phone ? "text-current" : "text-markdown-list-marker",
    // React's native disabled box is filled in both themes: #F7F6F5 empty and #EAEAE9 done in light,
    // #3B3B3B and #757575 in dark, with a dark mark on the done one.
    taskMarker: "-ms-[1.5px] size-[13px] rounded-[2px] border-foreground/19 bg-foreground/[0.04] dark:bg-foreground/15",
    taskMarkerChecked: "bg-foreground/10 dark:bg-foreground/45",
    taskCheckmark: "border-black/75",
    blockquote: cx(BLOCK_SPACING, "border-s-2 border-markdown-blockquote-border ps-[12.8px]", color.quote),
    alertNote: "border-status-info text-foreground",
    alertTip: "border-status-success text-foreground",
    alertImportant: "border-status-info text-foreground",
    alertWarning: "border-status-warning text-foreground",
    alertCaution: "border-status-error text-foreground",
    code: "rounded-[6px] bg-markdown-inline-code-chip px-[5.6px] py-[1.6px] font-mono text-[12px] leading-[15px] text-markdown-inline-code",
    // React's MarkdownInlineCode on a confirmed file (`data-openchamber-file-link`): a link, no chip.
    codeLink: "font-mono text-[12px] leading-[15px] text-markdown-link underline hover:text-markdown-link-hover",
    codeBlock: "rounded-[16px] border border-border/80 bg-surface-elevated",
    codeBlockHeader: "h-8 border-b border-border/70 ps-3 pe-1.5",
    codeBlockAction: "rounded-[5px]",
    codeBlockLanguage: "font-mono text-[13px] leading-[17.33px] text-surface-foreground",
    codeBlockCode: cx("font-mono px-3 py-2.5 text-foreground", codeType),
    codeBlockLineNumbers: "w-11 border-e border-border/70",
    codeBlockLineNumber: cx("font-mono mt-2.5 pe-3 text-markdown-code-line-number", codeType),
    strong: cx("font-semibold", color.strong),
    emphasis: cx("italic", color.emphasis),
    strikethrough: cx("line-through", color.strikethrough),
    link: linkClassName ?? color.link,
    table: BLOCK_SPACING,
    tableCell: cx(PROSE_COLOR[variant], "px-3 py-2"),
    tableHeaderCell: "px-3 py-2 font-semibold text-foreground",
    rule: "my-6 first:mt-0 last:mb-0 border-markdown-hr",
    summary: "py-1.5 font-medium",
    details: "my-3 first:mt-0 last:mb-0 min-w-0",
  };
}

// React's limit of path tokens confirmed per code block outside VS Code (`confirmCodePaths`).
const CODE_PATH_LIMIT = 80;

const LANGUAGE_RENDERERS: readonly MarkdownExtension[] = [
  { name: "mermaid", language: "mermaid" },
  { name: "openui-lang", language: "openui-lang" },
  { name: "svg", language: "svg" },
];

type MediaOwner = ReturnType<typeof createMarkdownMediaOwner>;
type MediaAsset = NonNullable<Awaited<ReturnType<MediaOwner["resolve"]>>>;
type MediaMode = "assistant" | "local" | "document";
type MediaDocument = {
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

// React's useNearMedia: an image loads once it comes near the screen, and stays loaded, as React's observer
// disconnects at its first intersection. TextView reports it (`onImageNear`, from
// `patches/nsh-text-view-image-visibility.patch`) when the scroll view around it makes its view, within a
// viewport of what shows, as React's `rootMargin: 100%` in a scroller. An engine without the patch gives no
// `context.key`, and its images count as near, as React's do without an IntersectionObserver.
function nearImages(): Pick<MediaDocument, "near" | "reach"> {
  const reached = new Map<string, Signal<boolean>>();
  const of = (key: string) => {
    let near = reached.get(key);
    if (!near) {
      near = signal(false);
      reached.set(key, near);
    }
    return near;
  };
  return { near: (key) => key === undefined || of(key)(), reach: (key) => of(key).set(true) };
}

const remoteMedia = (source: string) => /^(?:https?:)?\/\//i.test(source);
const incompleteMedia = (source: string) => source === "streamdown:incomplete-image";

// What a browser picks from `srcset` and `<picture>` (React's MarkdownPicture, MarkdownSource and
// useResolvedSrcset hand them to the browser): the first `<source>` whose `media` and `type` match, else
// the image's own `srcset` with `src` as its 1x candidate; of the candidates, the smallest whose density
// (a width candidate's width over the slot `sizes` gives) covers the screen's scale, else the densest.
// A media query's width reads the document's width, not the window's.
type SrcsetCandidate = { url: string; density?: number; width?: number };
const PICTURE_TYPES = /^image\/(?:png|jpe?g|gif|webp)$/i;

function srcsetCandidates(srcset: string): SrcsetCandidate[] {
  return srcset.split(",").flatMap((part): SrcsetCandidate[] => {
    const [url, ...descriptors] = part.trim().split(/\s+/);
    if (!url) return [];
    const descriptor = descriptors.join(" ");
    const width = /^(\d+)w$/i.exec(descriptor);
    if (width) return [{ url, width: Number(width[1]) }];
    const density = /^(\d*\.?\d+)x$/i.exec(descriptor);
    if (density) return [{ url, density: Number(density[1]) }];
    return descriptor ? [] : [{ url, density: 1 }];
  });
}

function mediaMatches(query: string | undefined, width: number, scheme: "light" | "dark"): boolean {
  if (!query?.trim()) return true;
  return query.split(",").some((alternative) => alternative.trim().split(/\s+and\s+/i).every((term) => {
    const condition = term.trim().toLowerCase();
    if (condition === "all" || condition === "screen" || condition === "only screen") return true;
    const feature = /^\(\s*([a-z-]+)\s*:\s*([^)]+?)\s*\)$/.exec(condition);
    if (!feature) return false;
    const [, name, value] = feature;
    if (name === "prefers-color-scheme") return value === scheme;
    const length = /^(-?\d*\.?\d+)px$/.exec(value ?? "");
    if (!length) return false;
    if (name === "min-width") return width >= Number(length[1]);
    if (name === "max-width") return width <= Number(length[1]);
    return false;
  }));
}

function slotWidth(sizes: string | undefined, width: number, scheme: "light" | "dark"): number {
  for (const entry of sizes?.split(",") ?? []) {
    const slot = /^\s*(\(.*\))?\s*(\d*\.?\d+)(px|vw)\s*$/i.exec(entry);
    if (!slot || !mediaMatches(slot[1], width, scheme)) continue;
    const length = Number(slot[2]);
    return slot[3]?.toLowerCase() === "vw" ? (width * length) / 100 : length;
  }
  return width;
}

function pickCandidate(candidates: readonly SrcsetCandidate[], slot: number, scale: number): string | undefined {
  const density = (candidate: SrcsetCandidate) =>
    candidate.width === undefined ? candidate.density ?? 1 : candidate.width / Math.max(slot, 1);
  const sorted = [...candidates].sort((a, b) => density(a) - density(b));
  return (sorted.find((candidate) => density(candidate) >= scale) ?? sorted.at(-1))?.url;
}

/** The source a document image draws: its own, or the `srcset` / `<picture>` candidate for this screen; null until the document is laid out when the choice reads its width. */
function pickImageSource(image: TextViewImage, width: number, scale: number, scheme: "light" | "dark"): string | null {
  const sources = image.sources ?? [];
  if (!image.srcset && sources.length === 0) return image.src;
  if (width <= 0) return null;
  for (const source of sources) {
    if (source.type && !PICTURE_TYPES.test(source.type)) continue;
    if (!mediaMatches(source.media, width, scheme)) continue;
    const picked = pickCandidate(srcsetCandidates(source.srcset), slotWidth(source.sizes, width, scheme), scale);
    if (picked) return picked;
  }
  if (!image.srcset) return image.src;
  const candidates = srcsetCandidates(image.srcset);
  if (image.src && !candidates.some((candidate) => candidate.width !== undefined || candidate.density === 1)) {
    candidates.push({ url: image.src, density: 1 });
  }
  return pickCandidate(candidates, slotWidth(image.sizes, width, scheme), scale) ?? image.src;
}

function MediaLabel(props: { source: string; name: string; title?: string; linked: boolean; state?: "loading" | "failed" }) {
  const label = () => (
    <View
      tooltip={props.state === "failed" ? t("common.image.loadFailed") : props.title}
      class="flex-row items-center gap-1 text-muted-foreground"
    >
      {props.state === "loading"
        ? <Spinner class="size-3.5" />
        : <Icon name={props.state === "failed" ? "error-warning" : "image"} class="size-3.5 shrink-0" />}
      <Text>{props.name}</Text>
    </View>
  );
  // A remote source outside a link opens on a press, as React's label link does; a linked one is the link's.
  if (!remoteMedia(props.source) || props.linked || /[?&]oc_(?:url|client)_token=/i.test(props.source)) return label();
  return <View role="link" class="text-markdown-link" onPress={() => void openUrl(props.source)}>{label()}</View>;
}

type MediaSize = { width: number; height: number };
type MediaProps = {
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

// One image or video of the document. A document image draws the `srcset` / `<picture>` candidate it
// picks for the screen, made again when the pick changes (a new width, scale or appearance).
function MarkdownMedia(props: MediaProps) {
  if (props.media.mode !== "document" || (!props.image.srcset && !props.image.sources?.length)) {
    return <MarkdownMediaSource {...props} source={props.image.src} />;
  }
  const picked = computed(() => pickImageSource(props.image, props.media.width(), pixelRatio(), props.media.scheme()));
  return () => {
    const source = picked();
    const name = markdownMediaFilename(props.image.src, props.image.alt ?? "");
    if (source === null) return <MediaLabel source={props.image.src} name={name} title={props.image.title} linked={props.linked} />;
    return untracked(() => <MarkdownMediaSource {...props} source={source} />);
  };
}

// One source of the document: registered with the owner while it shows, resolved through it once it is
// near the screen.
function MarkdownMediaSource(props: MediaProps & { source: string }) {
  const { owner, mode, onShowPopup } = props.media;
  const source = props.source;
  const alt = props.image.alt ?? "";
  const name = markdownMediaFilename(source, alt);
  if (incompleteMedia(source) || !source) return null;
  const video = props.video === true || (!props.linked && isVideoSource(source, alt));
  if (!owner || (mode !== "document" && !video && (remoteMedia(source) || props.linked))) {
    return <MediaLabel source={source} name={name} title={props.image.title} linked={props.linked} />;
  }
  if (props.linked) return <MediaLabel source={source} name={name} linked />;
  const registration = owner.register(source, alt);
  cleanup(registration.unregister);
  // Undefined while it resolves, null once it failed.
  const asset = signal<MediaAsset | null | undefined>(undefined);
  // As React's: images wait for the screen in chat and in documents, videos in chat only.
  const lazy = video ? mode === "assistant" : mode !== "local";
  const active = () => (!lazy || props.media.near(props.nearKey)) && (mode !== "assistant" || props.media.settled());
  effect(() => {
    if (!active()) return;
    let live = true;
    const read = video ? owner.resolveVideo(registration.image) : owner.resolve(registration.image);
    void read.then((value) => { if (live) asset.set(value); }, () => { if (live) asset.set(null); });
    return () => { live = false; };
  });
  let disposed = false;
  const reportSize = (size: MediaSize | null) => { if (!disposed) props.onSize?.(size); };
  cleanup(() => {
    props.onSize?.(null);
    disposed = true;
  });

  // React's MarkdownVideo recovery after a playback error: a runtime-owned remote URL gets a fresh
  // token, a local video is resolved again past the kept read, at most once in 10 s; the player then
  // loads again where it was, playing if it played. Otherwise the video fails to its label.
  let lastRetry = 0;
  let resume: { time: number; playing: boolean } | null = null;
  let position = { time: 0, at: 0, advancing: false };
  let player: { seek(seconds: number): void } | undefined;
  const paused = signal(true);
  const recover = () => {
    const now = Date.now();
    if (now - lastRetry < 10_000) {
      asset.set(null);
      return;
    }
    lastRetry = now;
    resume = { time: position.time, playing: position.advancing && now - position.at < 1500 };
    const read = remoteMedia(source) ? owner.refreshVideo(registration.image) : owner.resolveVideo(registration.image, true);
    void read.then((next) => { if (!disposed) asset.set(next ?? null); }, () => { if (!disposed) asset.set(null); });
  };

  const gallery = mode === "assistant" && Boolean(onShowPopup);
  const openGallery = () => {
    void owner.gallery(registration.image).then((found) => {
      const current = found?.items[found.index];
      if (!found || !current || !onShowPopup) return;
      const items = found.items.map((item) => ({ url: item.src, filename: item.filename, load: item.load }));
      onShowPopup({
        open: true,
        title: current.filename,
        content: "",
        metadata: { tool: "markdown-image-preview", filename: current.filename },
        image: { url: current.src, filename: current.filename, load: current.load, gallery: items, index: found.index },
      });
    }, () => undefined);
  };
  const natural = signal<MediaSize | null>(null);
  const aspect = () => {
    const size = natural();
    return props.fill && size ? { aspectRatio: size.width / size.height } : undefined;
  };
  return () => {
    const loaded = asset();
    const state = loaded === null ? "failed" : active() && loaded === undefined ? "loading" : undefined;
    if (!loaded) return <MediaLabel source={source} name={name} title={props.image.title} linked={false} state={state} />;
    if (video) {
      return (
        <Video
          ref={(node: { seek(seconds: number): void }) => { player = node; }}
          src={loaded.src}
          controls
          paused={paused()}
          class="max-w-full"
          accessibilityLabel={props.image.title || name}
          onLoad={() => {
            const saved = resume;
            resume = null;
            if (!saved) return;
            player?.seek(saved.time);
            if (saved.playing) paused.set(false);
          }}
          onProgress={(event: { currentTime: number }) => {
            position = { time: event.currentTime, at: Date.now(), advancing: event.currentTime > position.time };
          }}
          onError={recover}
        />
      );
    }
    const image = (
      <Image
        src={loaded.src}
        accessibilityLabel={alt || name}
        class={mode === "document" ? undefined : props.fill ? "w-full rounded-lg" : "max-h-[480px] max-w-full rounded-lg"}
        // Read in the prop's own JSX expression, so a size arriving restyles the image instead of making it again.
        style={aspect()}
        onLoad={(event: { size: MediaSize }) => {
          const known = untracked(natural);
          if (event.size.width > 0 && event.size.height > 0 && (known?.width !== event.size.width || known.height !== event.size.height)) {
            natural.set(event.size);
            reportSize(event.size);
          }
        }}
        onError={() => {
          reportSize(null);
          asset.set(null);
        }}
      />
    );
    if (!gallery) return image;
    return (
      <View
        role="button"
        accessibilityLabel={name}
        class={cx("overflow-hidden rounded-lg bg-muted/10", props.fill ? "w-full" : "max-w-full")}
        onPress={openGallery}
      >
        {image}
      </View>
    );
  };
}

// React's MarkdownParagraph in chat: a paragraph of several images and nothing else is a row of them,
// each as wide as its aspect ratio asks once every image has drawn (their heights then match), at most
// 30rem tall, wrapping; until then each draws at its own size, beside the others.
const IMAGE_ROW = "oc-image-row";
// React's MarkdownParagraph in a document: a paragraph that is only a bare video URL plays it.
const BARE_VIDEO = "oc-bare-video";

function MarkdownImageRow(props: { media: MediaDocument; images: readonly TextViewImage[]; class: string }) {
  const sizes = signal<ReadonlyMap<number, MediaSize>>(new Map());
  const report = (index: number, size: MediaSize | null) => {
    const previous = untracked(sizes);
    const known = previous.get(index);
    if (size ? known?.width === size.width && known.height === size.height : !known) return;
    const next = new Map(previous);
    if (size) next.set(index, size);
    else next.delete(index);
    sizes.set(next);
  };
  const ready = () => sizes().size === props.images.length;
  const rowStyle = () => {
    if (!ready()) return undefined;
    const known = [...sizes().values()];
    const ratios = known.reduce((sum, size) => sum + size.width / size.height, 0);
    const height = Math.min(480, ...known.map((size) => size.height));
    return { maxWidth: height * ratios + (known.length - 1) * 8 };
  };
  const itemStyle = (index: number) => {
    const size = ready() ? sizes().get(index) : undefined;
    if (!size) return undefined;
    const ratio = size.width / size.height;
    return { flexGrow: ratio, flexShrink: 1, flexBasis: 0, minWidth: 128 * ratio, maxWidth: Math.min(size.width, 480 * ratio) };
  };
  return (
    <View class={cx(props.class, "flex-row flex-wrap items-start gap-2")} style={rowStyle()}>
      {props.images.map((image, index) => (
        <View class={ready() ? undefined : "max-w-full"} style={itemStyle(index)}>
          <MarkdownMedia media={props.media} image={image} linked={false} fill={ready()} onSize={(size) => report(index, size)} />
        </View>
      ))}
    </View>
  );
}

const meaningfulInlines = (content: readonly TextViewInline[]) =>
  content.filter((inline) => inline.type !== "text" || inline.text.trim().length > 0);

// The custom block keeps the paragraph as its child, so a selection copies it as before (TextView
// writes a custom block's children as text and as Markdown; renderCustom draws it).
function mediaParagraph(paragraph: Extract<TextViewBlock, { type: "paragraph" }>, rows: boolean, videos: boolean): TextViewBlock | null {
  const nodes = meaningfulInlines(paragraph.content);
  if (rows && nodes.length > 1 && nodes.every((node) => node.type === "image")) {
    return { type: "custom", name: IMAGE_ROW, data: nodes, children: [paragraph] };
  }
  const link = nodes.length === 1 ? nodes[0] : undefined;
  const only = link?.type === "link" && link.content.length === 1 ? link.content[0] : undefined;
  if (videos && link?.type === "link" && only?.type === "text" && only.text === link.url && isBareVideoUrl(link.url)) {
    return { type: "custom", name: BARE_VIDEO, attributes: { src: link.url }, children: [paragraph] };
  }
  return null;
}

// The document's blocks with React's media paragraphs made custom nodes, wherever a paragraph sits;
// null when there is none, so the view keeps its Markdown.
function mediaBlocks(blocks: readonly TextViewBlock[], rows: boolean, videos: boolean): TextViewBlock[] | null {
  let changed = false;
  const next = blocks.map((block): TextViewBlock => {
    if (block.type === "paragraph") {
      const media = mediaParagraph(block, rows, videos);
      if (!media) return block;
      changed = true;
      return media;
    }
    if (block.type === "blockquote" || block.type === "details") {
      const children = mediaBlocks(block.children, rows, videos);
      if (!children) return block;
      changed = true;
      return { ...block, children };
    }
    if (block.type === "list") {
      let itemsChanged = false;
      const items = block.items.map((item) => {
        const children = mediaBlocks(item.children, rows, videos);
        if (!children) return item;
        itemsChanged = true;
        return { ...item, children };
      });
      if (!itemsChanged) return block;
      changed = true;
      return { ...block, items };
    }
    return block;
  });
  return changed ? next : null;
}

export function MarkdownContent(props: MarkdownContentProps) {
  const variant = () => props.variant ?? "assistant";
  const isStreaming = () => props.isStreaming ?? false;
  const purpose = () => props.purpose;
  const uiBlocks = () => (props.uiBlocks ?? false) && purpose() !== "copy";
  const svgFences = () => (props.svgFences ?? false) && !purpose();
  const extensions = () =>
    LANGUAGE_RENDERERS.filter((renderer) =>
      renderer.name === "openui-lang" ? uiBlocks() : renderer.name === "svg" ? svgFences() : true,
    );

  const renderCustom = (node: TextViewCustomNode, media: MediaDocument): JSX.Element => {
    if (node.name === IMAGE_ROW) {
      const images = Array.isArray(node.data) ? (node.data as TextViewImage[]) : [];
      return <MarkdownImageRow media={media} images={images} class={markdownClasses(variant()).paragraph ?? ""} />;
    }
    if (node.name === BARE_VIDEO) {
      const src = node.attributes?.src ?? "";
      // The player has no text: inside a text, its copy text keeps the URL in a selection copied
      // across it, as React's `data-oc-media-source` does (none for a URL carrying a token).
      return (
        <Text class={markdownClasses(variant()).paragraph ?? ""}>
          <View copyText={markdownMediaCopySource(src)}>
            <MarkdownMedia media={media} image={{ src }} linked={false} video />
          </View>
        </Text>
      );
    }
    const code = node.text ?? "";
    const renderer = { code, language: node.name, isIncomplete: isStreaming() };
    if (node.name === "mermaid") return <MarkdownMermaid {...renderer} />;
    if (node.name === "openui-lang") return <MarkdownUiBlock {...renderer} />;
    if (node.name === "svg") return <MarkdownSvg {...renderer} />;
    return <Text>{code}</Text>;
  };

  // The document's width, for the `srcset` candidate a document image picks.
  const layoutWidth = signal(0);

  // React's MarkdownMediaProvider: one owner per document, made again when the document's media scope changes.
  const mediaMode = (): MediaMode => (props.documentAssets || props.allowRawHtml ? "document" : props.mediaMode ?? "local");
  const mediaKey = computed(() => {
    if (props.purpose) return "none";
    const assets = props.documentAssets;
    if (assets) return `document\0${assets.filePath}\0${assets.workspaceRoot ?? ""}`;
    if (mediaMode() === "assistant") return props.sessionId && props.messageId ? `assistant\0${props.directory ?? ""}\0${props.sessionId}\0${props.messageId}` : "none";
    return `local\0${mediaMode()}`;
  });
  const mediaDocument = (): MediaDocument => {
    const mode = mediaMode();
    const readers = props.mediaReaders;
    const key = mediaKey();
    let owner: MediaOwner | null = null;
    if (key !== "none") {
      const assets = props.documentAssets;
      const scope = assets
        ? { mode: "document" as const, filePath: assets.filePath, workspaceRoot: assets.workspaceRoot }
        : mode === "assistant" && props.sessionId && props.messageId
          ? { mode: "assistant" as const, directory: props.directory ?? "", sessionId: props.sessionId, messageId: props.messageId }
          : mode === "document" ? { mode: "page" as const } : { mode: "local" as const };
      const none = async () => null;
      owner = createMarkdownMediaOwner({
        scope,
        isCurrent: () => mediaKey() === key,
        validateDataImage: readers?.validateDataImage ?? none,
        prepareAssistantImages: readers?.prepareAssistantImages ?? (async () => new Map()),
        readDocumentImage: readers?.readDocumentImage ?? none,
        resolveLocalVideo: readers?.resolveLocalVideo,
        readProjectUpload: readers?.readProjectUpload,
        refreshRemoteVideo: readers?.refreshRemoteVideo,
      });
    }
    return {
      owner,
      mode,
      settled: () => props.settled ?? !isStreaming(),
      onShowPopup: props.onShowPopup,
      width: layoutWidth,
      scheme: () => props.documentAssets?.colorScheme ?? colorScheme(),
      ...nearImages(),
    };
  };

  // React's media paragraphs (MarkdownParagraph): a settled reply's paragraph of several images is a row,
  // a document's bare video URL paragraph a player. TextView draws a paragraph as text, so the view gets the
  // document it parsed with those paragraphs as custom nodes, only when there is one; otherwise its Markdown.
  const markdownText = () => (isInvisibleText(props.content) ? "" : props.content);
  const markdownOptions = () => ({
    math: true,
    html: (props.allowRawHtml ?? false) && !props.literalText,
    alerts: true,
    streaming: isStreaming(),
  });
  const mediaDocumentBlocks = computed((): TextViewDocument | null => {
    if (purpose()) return null;
    const mode = mediaMode();
    const text = markdownText();
    const rows = mode === "assistant" && (props.settled ?? !isStreaming()) && (text.match(/!\[|<img\b/gi)?.length ?? 0) > 1;
    const videos = mode === "document" && text.includes("://");
    if (!rows && !videos) return null;
    const parsed = TextView.parse(text, markdownOptions(), [...extensions()]);
    const blocks = mediaBlocks(parsed.blocks, rows, videos);
    return blocks ? { ...parsed, blocks } : null;
  });

  // React's presentation file references: made per directory, used once the document settles (fileNavigation).
  const filesKey = computed(() =>
    (props.enableFileReferences ?? true) && !purpose() && props.fileReaders && props.directory ? props.directory : "");
  const fileNavigation = () => props.settled ?? !isStreaming();
  const fileReferences = () => {
    const directory = filesKey();
    const readers = props.fileReaders;
    if (!directory || !readers) return null;
    return createMarkdownFileReferences({ ...readers, directory, isCurrent: () => filesKey() === directory });
  };
  // React's openMarkdownDocumentLink: in a document, a plain press on a relative link opens it beside the document.
  const openDocumentLink = (event: TextViewLinkPressEvent): boolean => {
    const assets = props.documentAssets;
    const href = event.url;
    const { platform, control, shift, alt } = event.modifiers;
    if (!assets || platform || control || shift || alt || href.startsWith("#") || !href.trim()) return false;
    if (href.startsWith("//") || /^[a-z][a-z\d+.-]*:/i.test(href)) return false;
    let reference = href.split(/[?#]/, 1)[0] ?? "";
    try { reference = decodeURIComponent(reference); } catch { /* A literal percent is valid in a path. */ }
    assets.onOpenFile(toAbsoluteFilePath(assets.filePath.slice(0, assets.filePath.lastIndexOf("/") + 1) || "/", reference));
    return true;
  };
  const pressLink = (files: ReturnType<typeof fileReferences>, event: TextViewLinkPressEvent) => {
    if (openDocumentLink(event)) return;
    const asLink = () => {
      if (props.onLinkPress) props.onLinkPress(event.url);
      else if ((files || props.documentAssets) && !event.url.startsWith("#")) void openUrl(event.url);
    };
    if (files && fileNavigation() && files.openLink(event, asLink)) return;
    asLink();
  };
  // React's MarkdownInlineCode: a confirmed path in inline code opens once the document settles. An engine
  // without `patches/nsh/text-view-inline-code-press.patch` has no `inlineCodes` and never reports a press. A
  // confirmed path token in a code block (`codeBlockLinks`) reports its press the same way, with its text.
  const pressCode = (files: ReturnType<typeof fileReferences>, event: TextViewCodePressEvent) => {
    if (files && fileNavigation()) files.openCode(event);
  };

  const fallback = () => (
    <Text class={cx("whitespace-pre-wrap", PROSE[variant()], PROSE_COLOR[variant()])}>{props.content}</Text>
  );

  return (
    <View
      testID={props.testID}
      class={cx("w-full min-w-0", PROSE[variant()], props.className)}
      onLayout={(event: { bounds: { size: { width: number } } }) => layoutWidth.set(event.bounds.size.width)}
    >
      <ErrorBoundary fallback={fallback}>
        {() => {
          mediaKey();
          filesKey();
          return untracked(() => {
            const media = mediaDocument();
            const files = fileReferences();
            // React's useConfirmedInlineFile: once the document settles, the inline code that names a
            // file (from the document TextView parsed) is confirmed, and TextView draws only that as a link.
            const view = signal<TextViewRef | null>(null);
            const pressableCodes = signal<string[]>([]);
            const setPressable = (codes: string[]) => {
              if (untracked(pressableCodes).join("\0") !== codes.join("\0")) pressableCodes.set(codes);
            };
            // React's confirmCodePaths on each code block (`createMarkdownCodePlugin`'s `resolvePaths`): the
            // path tokens that name a file are underlined over the block's highlighting and open on a press
            // (`patches/nsh/text-view-code-block-links.patch`; without it no `codeBlocks` and none are).
            const codeBlockLinks = signal<TextViewCodeBlockLinks[]>([]);
            const codeWrap = select(useUIStore, (state) => state.codeBlockLineWrap);
            const setCodeBlockLinks = (links: TextViewCodeBlockLinks[]) => {
              if (JSON.stringify(untracked(codeBlockLinks)) !== JSON.stringify(links)) codeBlockLinks.set(links);
            };
            const tree = (
              <MarkdownFileReferencesContext.Provider value={files}>
                <TextView
                  ref={(ref: TextViewRef) => view.set(ref)}
                  testID={props.testID ? `${props.testID}-document` : undefined}
                  markdown={mediaDocumentBlocks() ? undefined : markdownText()}
                  document={mediaDocumentBlocks() ?? undefined}
                  options={markdownOptions()}
                  extensions={[...extensions()]}
                  renderCustom={(node: TextViewCustomNode) => renderCustom(node, media)}
                  classes={markdownClasses(variant(), phoneSurface(), props.linkClassName)}
                  selectable={!purpose()}
                  links={files || props.onLinkPress || props.documentAssets ? "report" : "open"}
                  onLinkPress={(event: TextViewLinkPressEvent) => pressLink(files, event)}
                  pressableCodes={pressableCodes()}
                  codeBlockLinks={codeBlockLinks()}
                  codeBlockHeader
                  codeBlockLineNumbers
                  codeBlockWrap={codeWrap()}
                  codeBlockActions={purpose() ? [] : [
                    { id: "wrap", label: t(codeWrap() ? "markdownRenderer.code.actions.disableWrapTitle" : "markdownRenderer.code.actions.enableWrapTitle") },
                    { id: "copy", label: t("markdownRenderer.code.actions.copyTitle"), confirmedLabel: t("markdownRenderer.code.actions.copiedTitle") },
                  ]}
                  renderCodeBlockAction={() => <Icon name="text-wrap" class="size-3.5" />}
                  onCodeBlockAction={(event) => {
                    if (event.id === "wrap") useUIStore.getState().setCodeBlockLineWrap(!codeWrap());
                  }}
                  onCodePress={(event: TextViewCodePressEvent) => pressCode(files, event)}
                  renderImage={(image: TextViewImage, context: TextViewImageContext) => (
                    <MarkdownMedia media={media} image={image} linked={Boolean(context.link)} nearKey={context.key} />
                  )}
                  onImageNear={(event: TextViewImageNearEvent) => media.reach(event.key)}
                />
              </MarkdownFileReferencesContext.Provider>
            );
            // Made after the view, so a new text reaches its `markdown` before this asks for its code.
            effect(() => {
              const ref = view();
              void props.content;
              if (!files || !fileNavigation() || !ref?.inlineCodes) {
                setPressable([]);
                return;
              }
              let live = true;
              void ref.inlineCodes()
                .then((codes) => files.confirmInlineCodes(codes))
                .then((codes) => { if (live) setPressable(codes); }, () => undefined);
              return () => { live = false; };
            });
            effect(() => {
              const ref = view();
              void props.content;
              void mediaDocumentBlocks();
              if (!files || !fileNavigation() || !ref?.codeBlocks) {
                setCodeBlockLinks([]);
                return;
              }
              let live = true;
              void ref.codeBlocks()
                .then((blocks) => Promise.all(blocks.map(async (code) => ({
                  code,
                  ranges: (await files.confirmCode(code, CODE_PATH_LIMIT)).map(({ start, end }) => ({ start, end })),
                }))))
                .then((links) => { if (live) setCodeBlockLinks(links.filter((link) => link.ranges.length > 0)); }, () => undefined);
              return () => { live = false; };
            });
            return tree;
          });
        }}
      </ErrorBoundary>
    </View>
  );
}

export function MarkdownRenderer(props: MarkdownRendererProps) {
  const variant = () => props.variant ?? "assistant";
  const isStreaming = () => props.isStreaming ?? false;
  const settledPart = () => {
    const part = props.part;
    return part && (part.type === "text" || part.type === "reasoning") && part.time?.end !== undefined ? part : undefined;
  };
  const body = () => (
    <MarkdownContent
      testID={props.testID}
      content={variant() === "assistant" ? fenceUiBlocks(props.content) : props.content}
      singleTilde={false}
      mode={isStreaming() || (props.part && !settledPart()) ? "streaming" : "static"}
      mediaMode={variant() === "assistant" ? "assistant" : "local"}
      isStreaming={isStreaming()}
      variant={variant()}
      className={props.className}
      chatTableExpansion={variant() === "assistant"}
      directory={props.directory ?? ""}
      settled={!isStreaming()}
      sessionId={settledPart()?.sessionID}
      messageId={props.messageId}
      onShowPopup={props.onShowPopup}
      enableFileReferences={props.enableFileReferences ?? true}
      loopbackPreview
      uiBlocks={variant() === "assistant"}
      guestLinks={props.guestLinks ?? null}
      onLinkPress={props.onLinkPress}
      mediaReaders={props.mediaReaders}
      fileReaders={props.fileReaders}
    />
  );
  return () => {
    if (props.isAnimated === false) return body();
    return <FadeInOnReveal skipAnimation={props.skipFadeIn ?? false}>{body()}</FadeInOnReveal>;
  };
}

export function SimpleMarkdownRenderer(props: SimpleMarkdownRendererProps) {
  const parsed = () =>
    props.frontmatter && props.parsedFrontmatter
      ? props.parsedFrontmatter
      : { frontmatter: null, body: props.content };
  return (
    <>
      {() => {
        const frontmatter = parsed().frontmatter;
        return props.frontmatter === "properties" && frontmatter ? <FrontmatterProperties frontmatter={frontmatter} /> : null;
      }}
      <MarkdownContent
        testID={props.testID}
        content={parsed().body}
        variant={props.variant}
        className={props.className}
        linkClassName={props.linkClassName}
        allowRawHtml={props.allowRawHtml}
        singleTilde={props.singleTilde}
        directory={props.directory ?? ""}
        mode="static"
        settled
        sessionId={props.sessionId}
        messageId={props.messageId}
        enableFileReferences={props.enableFileReferences}
        disableLinkSafety={props.disableLinkSafety}
        tableWidthScope={props.tableWidthScope}
        loopbackPreview={props.loopbackPreview}
        documentAssets={props.documentAssets}
        onShowPopup={props.onShowPopup}
        mermaidControls={props.mermaidControls}
        chatTableExpansion={props.chatTableExpansion}
        theme={props.theme}
        repositoryLinks={props.repositoryLinks}
        emojiShortcodes={props.emojiShortcodes}
        windowed={props.windowed}
        uiBlocks={props.uiBlocks}
        svgFences={props.svgFences}
        literalText={props.literalText}
        guestLinks={props.guestLinks}
        onLinkPress={props.onLinkPress}
        mediaReaders={props.mediaReaders}
        fileReaders={props.fileReaders}
      />
    </>
  );
}
