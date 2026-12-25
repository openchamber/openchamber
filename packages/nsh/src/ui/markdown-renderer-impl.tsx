import { cleanup, colorScheme, computed, effect, ErrorBoundary, Image, openUrl, pixelRatio, signal, Text, untracked, Video, View } from "nsh";
import type { JSX, Modifiers, Signal } from "nsh";
import { TextView } from "nsh/base";
import type { TextViewBlock, TextViewCodeBlockLinks, TextViewCodePressEvent, TextViewCustomNode, TextViewDocument, TextViewImage, TextViewImageContext, TextViewImageNearEvent, TextViewInline, TextViewLinkPressEvent, TextViewRef } from "nsh/base";

import { splitFrontmatter } from "@/components/chat/markdown/frontmatter";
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
import { tableCellWrap } from "../stores/chat-wrap";
import { cx } from "./class-names";
import { FadeInOnReveal } from "./fade-in-on-reveal";
import { FrontmatterProperties } from "./frontmatter-properties";
import { Icon } from "./icon";
import { cardTableClasses, FIND_CLASSES, markdownClasses, PROSE, PROSE_COLOR, purposeClasses, QUIET_FIND_CLASSES, tableHeadingScale } from "./markdown-classes";
import type { MarkdownVariant } from "./markdown-classes";
import { drawnAlertTitle, mayHaveAlerts, withAlertTitles } from "./markdown-alerts";
import { createMarkdownFileReferences } from "./markdown-file-references";
import type { MarkdownFind } from "./markdown-find";
import { fenceExtensions, renderFence } from "./markdown-fences";
import { pickImageSource } from "./markdown-image-source";
import { MarkdownFileReferencesContext } from "./markdown-link";
import { createMarkdownMediaOwner } from "./markdown-media-owner";
import { drawnTableCell, tableActions, tableCellExtensions } from "./markdown-table-cells";
import type { MarkdownTableCell } from "./markdown-table-cells";
import { Spinner } from "./spinner";

/** What the media owner reads from the runtime (`markdownImageAssets`, `runtimeFetch`, the authenticated asset URL in React); the host gives them. */
export type MarkdownMediaReaders = Omit<Parameters<typeof createMarkdownMediaOwner>[0], "scope" | "isCurrent">;

/** What the file references read and do in the runtime (`checkFileReference`, `lookupFilesByName`, `useOpenMarkdownFile` in React); the host gives them. */
export type MarkdownFileReaders = Omit<Parameters<typeof createMarkdownFileReferences>[0], "directory" | "isCurrent">;

export type { MarkdownVariant } from "./markdown-classes";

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
  onLinkPress?: (url: string, modifiers?: Modifiers) => void;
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
  filePreview?: boolean;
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
  cardTables?: boolean;
  tableCell?: MarkdownTableCell;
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
  onLinkPress?: (url: string, modifiers?: Modifiers) => void;
  /** The runtime reads behind the document's images and videos. Absent: remote images in a document and local-mode sources draw as they are; chat images and local files show their label. */
  mediaReaders?: MarkdownMediaReaders;
  /** The runtime side of file references in links. Absent: links open as links, no file opens in the app. */
  fileReaders?: MarkdownFileReaders;
  find?: MarkdownFind;
  testID?: string;
};

export type SimpleMarkdownRendererProps = Omit<
  MarkdownContentProps,
  "directory" | "mode" | "mediaMode" | "isStreaming" | "settled" | "purpose" | "preparedHighlights" | "onExportCode"
> & {
  frontmatter?: "hide" | "properties";
  directory?: string | null;
  hostsDiagramPreview?: boolean;
};

// React's limit of path tokens confirmed per code block outside VS Code (`confirmCodePaths`).
const CODE_PATH_LIMIT = 80;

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

function MediaLabel(props: { source: string; name: string; title?: string; linked: boolean; state?: "loading" | "failed" }) {
  const label = () => (
    <View
      tooltip={props.state === "failed" ? t("common.image.loadFailed") : props.title}
      class="flex-row items-center gap-1 pt-0.5 -translate-y-0.5 text-muted-foreground"
    >
      {props.state === "loading"
        ? <Spinner class="size-3.5" />
        : <Icon name={props.state === "failed" ? "error-warning" : "image"} class="size-3.5 shrink-0" />}
      <Text class="min-w-0 shrink">{props.name}</Text>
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
  const extensions = () => [
    ...fenceExtensions({ content: props.content, uiBlocks: uiBlocks(), svg: svgFences(), proposals: !purpose() }),
    ...tableCellExtensions(props.tableCell),
  ];
  const textClasses = () => {
    const classes = markdownClasses(variant(), phoneSurface(), props.linkClassName, props.filePreview);
    return props.cardTables ? cardTableClasses(classes) : classes;
  };

  const renderCustom = (node: TextViewCustomNode, media: MediaDocument): JSX.Element => {
    const drawn = drawnTableCell(node, props.tableCell) ?? drawnAlertTitle(node);
    if (drawn) return drawn;
    if (node.name === IMAGE_ROW) {
      const images = Array.isArray(node.data) ? (node.data as TextViewImage[]) : [];
      return <MarkdownImageRow media={media} images={images} class={cx(PROSE_COLOR[variant()], markdownClasses(variant()).paragraph)} />;
    }
    if (node.name === BARE_VIDEO) {
      const src = node.attributes?.src ?? "";
      // The player has no text: inside a text, its copy text keeps the URL in a selection copied
      // across it, as React's `data-oc-media-source` does (none for a URL carrying a token).
      return (
        <Text class={cx(PROSE_COLOR[variant()], markdownClasses(variant()).paragraph)}>
          <View copyText={markdownMediaCopySource(src)}>
            <MarkdownMedia media={media} image={{ src }} linked={false} video />
          </View>
        </Text>
      );
    }
    return renderFence(node, isStreaming(), props.directory ?? "");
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
    const mode = purpose() ? null : mediaMode();
    const text = markdownText();
    const rows = mode === "assistant" && (props.settled ?? !isStreaming()) && (text.match(/!\[|<img\b/gi)?.length ?? 0) > 1;
    const videos = mode === "document" && text.includes("://");
    const alerts = mayHaveAlerts(text);
    if (!rows && !videos && !alerts) return null;
    const parsed = TextView.parse(text, markdownOptions(), [...extensions()]);
    const media = mediaBlocks(parsed.blocks, rows, videos);
    const document = media ? { ...parsed, blocks: media } : parsed;
    return alerts ? withAlertTitles(document) : media && document;
  });

  const shownDocument = computed((): TextViewDocument =>
    mediaDocumentBlocks() ?? TextView.parse(markdownText(), markdownOptions(), [...extensions()]));
  effect(() => props.find?.attach(shownDocument));
  const findMark = () => {
    const mark = props.find?.mark();
    return mark ? { terms: mark.terms, current: mark.current } : undefined;
  };
  const findClasses = () => props.find?.mark()?.quiet ? QUIET_FIND_CLASSES : FIND_CLASSES;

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
      if (props.onLinkPress) props.onLinkPress(event.url, event.modifiers);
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
            const codeWrap = select(useUIStore, (state) => purpose() === "image" || state.codeBlockLineWrap);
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
                  classes={{ ...textClasses(), ...purposeClasses(purpose()), ...findClasses() }}
                  tableCellWrap={tableCellWrap()}
                  tableFill={props.cardTables}
                  tableHeadingScale={tableHeadingScale(variant(), phoneSurface())}
                  tableBlockCells={props.tableCell !== undefined}
                  deferTableActionsWhileStreaming
                  renderTableActions={purpose() ? undefined : tableActions(props.tableCell)}
                  search={findMark()}
                  onSearchMatchLayout={({ top, height }) => {
                    const node = untracked(view)?.node;
                    if (node) props.find?.report(node, top, height);
                  }}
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
  const parsed = computed(() => props.frontmatter ? splitFrontmatter(props.content) : { frontmatter: null, body: props.content });
  return (
    <>
      {() => {
        const frontmatter = parsed().frontmatter;
        return props.frontmatter === "properties" && frontmatter ? <FrontmatterProperties frontmatter={frontmatter} find={props.find} /> : null;
      }}
      <MarkdownContent
        testID={props.testID}
        content={parsed().body}
        variant={props.variant}
        className={props.className}
        linkClassName={props.linkClassName}
        filePreview={props.filePreview}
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
        find={props.find}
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
