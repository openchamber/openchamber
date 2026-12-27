import { computed, Text, untracked, View } from "nsh";
import type { ScrollRef, ViewRef } from "nsh";

import { t as translateText } from "../lib/i18n";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FilePreviewComments } from "./file-preview-comment-menu";
import { createMarkdownFind } from "./markdown-find";
import { MarkdownPreviewOutline, type MarkdownPreviewOutlineProps } from "./markdown-preview-outline";
import { MarkdownPreviewSearch, type MarkdownPreviewSearchProps } from "./markdown-preview-search";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import type { useFileComments } from "./use-file-comments";
import type { useFilePreviewRendering } from "./use-file-preview-rendering";

const LARGE_FILE_BYTES = 500 * 1024;

const PREVIEW_PADDING = 12;
const MAX_POSITIONS = 100;
const positions = new Map<string, number>();

function rememberPosition(key: string, top: number) {
  positions.delete(key);
  positions.set(key, top);
  if (positions.size <= MAX_POSITIONS) return;
  const oldest = positions.keys().next().value;
  if (oldest !== undefined) positions.delete(oldest);
}

export type RenderFileMarkdownPreviewArgs = {
  fileComments: Pick<ReturnType<typeof useFileComments>, "markdownPreviewRef">;
  fileDocument: { fileContent: string; filePositionKey?: string };
  fileEditorExtensions: { previewFontStyle: { fontSize?: number } };
  filePreviewRendering: Pick<ReturnType<typeof useFilePreviewRendering>, "markdownDocumentAssets" | "setMainMarkdownScroller">;
  markdownPreview: {
    focusMdPreviewContainer: () => void;
    mdPreviewContainerRef?: { current: ViewRef | null };
    mdPreviewFocusProps?: { onFocusIn: () => void; onFocusOut: () => void };
    mdPreviewFindFocusNonce: number;
    mdPreviewFindOpen: boolean;
    mdPreviewOutlineOpen: boolean;
    setMdPreviewFindOpen: MarkdownPreviewSearchProps["onOpenChange"];
    setMdPreviewOutlineOpen: MarkdownPreviewOutlineProps["onOpenChange"];
  };
  tabs: { selectedFile: { path: string } | null };
  t: typeof translateText;
  testID?: string;
};

export function renderFileMarkdownPreview(args: RenderFileMarkdownPreviewArgs) {
  return args.tabs.selectedFile ? <FileMarkdownPreview args={() => args} /> : null;
}

export function FileMarkdownPreview(props: { args: () => RenderFileMarkdownPreviewArgs }) {
  const a = () => props.args();
  const id = (part: string) => {
    const testID = a().testID;
    return testID ? `${testID}-${part}` : undefined;
  };
  const path = computed(() => a().tabs.selectedFile?.path ?? "");
  const content = computed(() => a().fileDocument.fileContent);
  const large = computed(() => content().length > LARGE_FILE_BYTES);
  const positionKey = untracked(() => a().fileDocument.filePositionKey);
  let scroller: ScrollRef | null = null;
  let frame: ViewRef | null = null;
  let body: ViewRef | null = null;
  let offset = 0;
  let restoring = positionKey === undefined ? undefined : positions.get(positionKey);

  const linkContainer = () => {
    const { mdPreviewContainerRef } = untracked(a).markdownPreview;
    if (mdPreviewContainerRef && frame) mdPreviewContainerRef.current = frame;
  };
  const focusFrame = () => frame?.focus();

  const find = createMarkdownFind((place) => {
    const target = scroller;
    const inner = body;
    if (!target || !inner) return;
    void Promise.all([place.view.measure(), target.measure(), inner.measure()]).then(([view, port, whole]) => {
      if (!view || !port || !whole || scroller !== target) return;
      const top = view.pagePosition.y + place.top - port.pagePosition.y;
      const bottom = top + place.height - port.bounds.size.height;
      const distance = place.kind === "heading" || top < 0 ? top : Math.max(0, bottom);
      if (distance === 0) return;
      const end = whole.bounds.size.height + 2 * PREVIEW_PADDING - port.bounds.size.height;
      restoring = undefined;
      target.scrollTo({ y: Math.max(0, Math.min(offset + distance, end)), animated: false });
    });
  });

  const restore = () => {
    const target = scroller;
    const inner = body;
    const top = restoring;
    if (!target || !inner || top === undefined) return;
    void Promise.all([target.measure(), inner.measure()]).then(([port, whole]) => {
      if (!port || !whole || restoring !== top) return;
      if (whole.bounds.size.height + 2 * PREVIEW_PADDING - port.bounds.size.height < top - 1) return;
      restoring = undefined;
      target.scrollTo({ y: top, animated: false });
    });
  };

  return (
    <View
      testID={a().testID}
      ref={(node: ViewRef) => { frame = node; linkContainer(); }}
      focusable
      {...untracked(a).markdownPreview.mdPreviewFocusProps}
      class="relative h-full min-h-0 outline-none"
    >
      <OverlayScroll
        testID={id("scroller")}
        ref={(node) => {
          scroller = node;
          untracked(() => a().filePreviewRendering.setMainMarkdownScroller(node));
          linkContainer();
        }}
        class="h-full"
        contentClass="p-3"
        onScroll={({ y }) => {
          offset = y;
          if (positionKey !== undefined && restoring === undefined) rememberPosition(positionKey, y);
        }}
      >
        <View ref={(node: ViewRef) => { body = node; }} onLayout={restore} onPressDown={() => a().markdownPreview.focusMdPreviewContainer()}>
          {() => large() ? (
            <View testID={id("large-warning")} class="mb-3 rounded-md bg-status-warning/10 px-3 py-2">
              <Text class="text-sm text-status-warning">
                {a().t("filesView.warning.largeFilePreviewLimited", { sizeKb: Math.round(content().length / 1024) })}
              </Text>
            </View>
          ) : null}
          <FilePreviewComments testID={id("comments")} filePath={path()} fileContent={content()}>
            <ErrorBoundary
              fallback={(
                <View testID={id("unavailable")} class="rounded-md bg-destructive/10 px-3 py-2">
                  <Text class="mb-1 font-medium text-destructive">{a().t("filesView.error.previewUnavailable")}</Text>
                  <Text class="text-sm text-muted-foreground">{a().t("filesView.error.switchToEditMode")}</Text>
                </View>
              )}
            >
              <View testID={id("content")}>
                <SimpleMarkdownRenderer
                  content={content()}
                  documentAssets={a().filePreviewRendering.markdownDocumentAssets()}
                  className="typography-markdown-body"
                  frontmatter="properties"
                  enableFileReferences={false}
                  allowRawHtml
                  svgFences
                  windowed
                  filePreview
                  filePreviewTextSize={a().fileEditorExtensions.previewFontStyle.fontSize}
                  tableWidthScope={path()}
                  hostsDiagramPreview
                  find={find}
                />
              </View>
            </ErrorBoundary>
          </FilePreviewComments>
        </View>
      </OverlayScroll>
      <MarkdownPreviewSearch
        testID={id("find")}
        open={a().markdownPreview.mdPreviewFindOpen}
        onOpenChange={(open) => a().markdownPreview.setMdPreviewFindOpen(open)}
        onClosed={focusFrame}
        focusNonce={a().markdownPreview.mdPreviewFindFocusNonce}
        findMatches={find.count}
        onMatchChange={find.showMatch}
        contentVersion={content()}
      />
      <MarkdownPreviewOutline
        testID={id("outline")}
        open={a().markdownPreview.mdPreviewOutlineOpen}
        onOpenChange={(open) => a().markdownPreview.setMdPreviewOutlineOpen(open)}
        headings={find.headings()}
        onSelectHeading={(_heading, index) => find.showHeading(index)}
        onFocusContainer={focusFrame}
      />
    </View>
  );
}
