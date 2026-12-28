import { colorScheme, computed, effect, ErrorBoundary, signal, Text, untracked, View } from "nsh";
import type { JSX, Modifiers, Signal } from "nsh";
import { TextView } from "nsh/base";
import type { TextViewCodeBlockLinks, TextViewCodePressEvent, TextViewCustomNode, TextViewDocument, TextViewImage, TextViewImageContext, TextViewImageNearEvent, TextViewLinkPressEvent, TextViewRef } from "nsh/base";
import { LinkIcons } from "openchamber-native";
import type { PartLink } from "openchamber-native";

import { splitFrontmatter } from "@/components/chat/markdown/frontmatter";
import type { MarkdownDocumentAssets } from "@/components/chat/markdown/MarkdownMediaContext";
import { markdownMediaCopySource } from "@/components/chat/markdown/markdownVideo";
import type { MermaidControls } from "@/components/chat/markdown/MarkdownPresentationContext";
import type { ToolPopupContent } from "@/components/chat/message/types";
import type { EmojiShortcodes } from "@/lib/emoji/shortcodes";
import type { RepositoryLinkContext } from "@/lib/source-control/repositoryLinks";
import type { Theme } from "@/types/theme";
import { fenceUiBlocks } from "@/components/chat/uiBlocks/taggedBlocks";
import type { GuestLinkRule } from "@/lib/guests/links";
import { isInvisibleText } from "@/lib/invisibleText";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import { isAppLinkUrl } from "@/lib/url";
import type { Part } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";

import { openPressedLink } from "../state/app-link-confirmation";
import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { tableCellWrap } from "../stores/chat-wrap";
import { cx } from "./class-names";
import { FadeInOnReveal } from "./fade-in-on-reveal";
import { FrontmatterProperties } from "./frontmatter-properties";
import { Icon } from "./icon";
import { cardTableClasses, chatTextClasses, filePreviewClasses, filePreviewStyles, FIND_CLASSES, markdownClasses, PROSE, PROSE_COLOR, purposeClasses, QUIET_FIND_CLASSES, tableHeadingScale, HTML_IMAGE_CLASSES } from "./markdown-classes";
import type { MarkdownVariant } from "./markdown-classes";
import { drawnAlertTitle, mayHaveAlerts, REACT_BLOCK_GAP, withAlertTitles } from "./markdown-alerts";
import { documentMediaReaders } from "./markdown-document-readers";
import { createMarkdownFileReferences, isForeignNetworkPath } from "./markdown-file-references";
import type { MarkdownFind } from "./markdown-find";
import { drawnDisclosureSpace, mayHaveListDisclosures, withDisclosureSpace } from "./markdown-list-disclosures";
import { mayEndWithQuote, startsWithQuote } from "./markdown-quote-edges";
import { fenceExtensions, renderFence } from "./markdown-fences";
import { MarkdownFileReferencesContext } from "./markdown-link";
import { MarkdownLinkIcon } from "./markdown-link-icon";
import { createMarkdownMediaOwner } from "./markdown-media-owner";
import { drawnTableCell, tableActions, tableCellExtensions } from "./markdown-table-cells";
import type { MarkdownTableCell } from "./markdown-table-cells";
import { BARE_VIDEO, IMAGE_ROW, type MediaDocument, type MediaMode, type MediaOwner } from "./markdown-renderer-model";
import { MarkdownMedia, MarkdownImageRow, mediaBlocks } from "./markdown-media-source";
import { InChatText } from "./root-size";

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
  filePreviewTextSize?: number;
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
  const fileTextSize = () => (touchType() ? undefined : props.filePreviewTextSize);
  const inChatText = InChatText();
  const textClasses = () => {
    const base = markdownClasses(variant(), touchType(), props.linkClassName, props.filePreview);
    const size = fileTextSize();
    const classes = size !== undefined ? filePreviewClasses(base, size) : inChatText && !touchType() ? chatTextClasses(base, variant()) : base;
    return props.cardTables ? cardTableClasses(classes) : classes;
  };

  const textStyles = computed(() => {
    const size = fileTextSize();
    return size === undefined ? undefined : filePreviewStyles(size);
  });

  const renderCustom = (node: TextViewCustomNode, media: MediaDocument): JSX.Element => {
    const drawn = drawnTableCell(node, props.tableCell) ?? drawnAlertTitle(node) ?? drawnDisclosureSpace(node);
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
    return renderFence(node, isStreaming(), props.directory ?? "", () => {
      const { toolbarSlot, ...controls } = props.mermaidControls ?? {};
      return { mermaidControls: props.mermaidControls && controls, purpose: purpose(), theme: props.theme, onShowPopup: props.onShowPopup };
    });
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
    disclosures: !props.literalText,
    alerts: true,
    streaming: isStreaming(),
  });
  const mediaDocumentBlocks = computed((): TextViewDocument | null => {
    const mode = purpose() ? null : mediaMode();
    const text = markdownText();
    const rows = mode === "assistant" && (props.settled ?? !isStreaming()) && (text.match(/!\[|<img\b/gi)?.length ?? 0) > 1;
    const videos = mode === "document" && text.includes("://");
    const alerts = mayHaveAlerts(text);
    const disclosures = !props.literalText && mayHaveListDisclosures(text);
    if (!rows && !videos && !alerts && !disclosures) return null;
    const parsed = TextView.parse(text, markdownOptions(), [...extensions()]);
    const media = mediaBlocks(parsed.blocks, rows, videos);
    if (!media && !alerts && !disclosures) return null;
    const document = media ? { ...parsed, blocks: media } : parsed;
    const titled = alerts ? withAlertTitles(document) : document;
    return disclosures ? withDisclosureSpace(titled) : titled;
  });

  const readDocument = (): TextViewDocument =>
    mediaDocumentBlocks() ?? TextView.parse(markdownText(), markdownOptions(), [...extensions()]);
  const quoteFirst = computed(() => startsWithQuote(markdownText()));
  const quoteLast = computed(() => {
    if (variant() !== "assistant" || !mayEndWithQuote(markdownText())) return false;
    const { blocks, footnotes } = readDocument();
    return !footnotes?.length && blocks.at(-1)?.type === "blockquote";
  });
  const quoteEdges = computed(() => ({
    marginTop: quoteFirst() ? REACT_BLOCK_GAP : undefined,
    marginBottom: quoteLast() ? REACT_BLOCK_GAP : undefined,
  }));
  effect(() => props.find?.attach(computed(readDocument)));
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
    const path = toAbsoluteFilePath(assets.filePath.slice(0, assets.filePath.lastIndexOf("/") + 1) || "/", reference);
    if (!isForeignNetworkPath(path, assets.filePath)) assets.onOpenFile(path);
    return true;
  };
  const pressLink = (files: ReturnType<typeof fileReferences>, event: TextViewLinkPressEvent) => {
    if (openDocumentLink(event)) return;
    const asLink = () => {
      if (props.onLinkPress) props.onLinkPress(event.url, event.modifiers);
      else if (files || props.documentAssets ? !event.url.startsWith("#") : isAppLinkUrl(event.url)) openPressedLink(event.url);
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
      style={quoteEdges()}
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
                <LinkIcons renderLinkIcon={purpose() ? undefined : (link: PartLink) => <MarkdownLinkIcon link={link} files={files} settled={fileNavigation} />}>
                  <TextView
                    ref={(ref: TextViewRef) => view.set(ref)}
                    testID={props.testID ? `${props.testID}-document` : undefined}
                    markdown={mediaDocumentBlocks() ? undefined : markdownText()}
                    document={mediaDocumentBlocks() ?? undefined}
                    options={markdownOptions()}
                    extensions={[...extensions()]}
                    renderCustom={(node: TextViewCustomNode) => renderCustom(node, media)}
                    classes={{ ...textClasses(), ...(props.allowRawHtml ? HTML_IMAGE_CLASSES : undefined), ...purposeClasses(purpose()), ...findClasses() }}
                    style={textStyles()?.root}
                    styles={textStyles()}
                    tableCellWrap={tableCellWrap()}
                    tableFill={props.cardTables}
                    tableHeadingScale={tableHeadingScale(variant(), touchType())}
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
                </LinkIcons>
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
        filePreviewTextSize={props.filePreviewTextSize}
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
        mediaReaders={props.mediaReaders ?? documentMediaReaders}
        fileReaders={props.fileReaders}
      />
    </>
  );
}
