import { Text, View } from "nsh";
import type { ViewStyle } from "nsh";

import { t as translateText } from "../lib/i18n";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FilePreviewCommentMenu } from "./file-preview-comment-menu";
import { MarkdownPreviewOutline, type MarkdownPreviewOutlineProps, type PreviewHeading } from "./markdown-preview-outline";
import { MarkdownPreviewSearch, type MarkdownPreviewSearchProps } from "./markdown-preview-search";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import type { useFileComments } from "./use-file-comments";
import type { useFilePreviewRendering } from "./use-file-preview-rendering";

const LARGE_FILE_BYTES = 500 * 1024;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ATX = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const inlineText = (text: string) => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim();

export function markdownSourceHeadings(source: string): PreviewHeading[] {
  const lines = source.split(/\r?\n/);
  const headings: PreviewHeading[] = [];
  let start = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
    if (end > 0) start = end + 1;
  }
  let fence: string | null = null;
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const marker = FENCE.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    const atx = ATX.exec(line);
    if (atx) {
      const text = inlineText(atx[2] ?? "");
      if (text) headings.push({ level: atx[1]?.length ?? 1, text });
      continue;
    }
    const underline = SETEXT.exec(lines[index + 1] ?? "");
    const text = inlineText(line);
    if (underline && text && !/^ {0,3}([-*_>]|\d+[.)])/.test(line)) {
      headings.push({ level: underline[1]?.startsWith("=") ? 1 : 2, text });
      index += 1;
    }
  }
  return headings;
}

export function countMarkdownMatches(source: string, query: string): number {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const haystack = source.toLowerCase();
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count += 1;
  return count;
}

export type RenderFileMarkdownPreviewArgs = {
  fileComments: Pick<ReturnType<typeof useFileComments>, "markdownPreviewRef">;
  fileDocument: { fileContent: string; fileContentRevision?: number };
  fileEditorExtensions: { previewFontStyle: ViewStyle };
  filePreviewRendering: Pick<ReturnType<typeof useFilePreviewRendering>, "markdownDocumentAssets" | "setMainMarkdownScroller">;
  markdownPreview: {
    focusMdPreviewContainer: () => void;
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

export function renderFileMarkdownPreview({ fileComments, fileDocument, fileEditorExtensions, filePreviewRendering, markdownPreview, tabs, t, testID }: RenderFileMarkdownPreviewArgs) {
  const { fileContent } = fileDocument;
  const { previewFontStyle } = fileEditorExtensions;
  const { markdownDocumentAssets, setMainMarkdownScroller } = filePreviewRendering;
  const { focusMdPreviewContainer, mdPreviewFindFocusNonce, mdPreviewFindOpen, mdPreviewOutlineOpen, setMdPreviewFindOpen, setMdPreviewOutlineOpen } = markdownPreview;
  const { selectedFile } = tabs;
  const id = (part: string) => (testID ? `${testID}-${part}` : undefined);
  if (!selectedFile) return null;
  return (
    <View testID={testID} class="relative h-full min-h-0">
      <OverlayScroll
        testID={id("scroller")}
        ref={setMainMarkdownScroller}
        class="h-full"
        contentClass="p-3"
      >
        <View onPressDown={() => focusMdPreviewContainer()}>
          <FilePreviewCommentMenu filePath={selectedFile.path} fileContent={fileContent} />
          {fileContent.length > LARGE_FILE_BYTES ? (
            <View testID={id("large-warning")} class="mb-3 rounded-md bg-status-warning/10 px-3 py-2">
              <Text class="text-sm text-status-warning">
                {t("filesView.warning.largeFilePreviewLimited", { sizeKb: Math.round(fileContent.length / 1024) })}
              </Text>
            </View>
          ) : null}
          <ErrorBoundary
            fallback={(
              <View testID={id("unavailable")} class="rounded-md bg-destructive/10 px-3 py-2">
                <Text class="mb-1 font-medium text-destructive">{t("filesView.error.previewUnavailable")}</Text>
                <Text class="text-sm text-muted-foreground">{t("filesView.error.switchToEditMode")}</Text>
              </View>
            )}
          >
            <View testID={id("content")} style={previewFontStyle}>
              <SimpleMarkdownRenderer
                content={fileContent}
                documentAssets={markdownDocumentAssets()}
                className="typography-markdown-body"
                frontmatter="properties"
                enableFileReferences={false}
                allowRawHtml
                svgFences
                windowed
                tableWidthScope={selectedFile.path}
                hostsDiagramPreview
              />
            </View>
          </ErrorBoundary>
        </View>
      </OverlayScroll>
      <MarkdownPreviewSearch
        open={mdPreviewFindOpen}
        onOpenChange={setMdPreviewFindOpen}
        focusNonce={mdPreviewFindFocusNonce}
        findMatches={(query) => countMarkdownMatches(fileContent, query)}
        contentVersion={fileDocument.fileContentRevision ?? fileContent.length}
      />
      <MarkdownPreviewOutline
        open={mdPreviewOutlineOpen}
        onOpenChange={setMdPreviewOutlineOpen}
        headings={markdownSourceHeadings(fileContent)}
        onFocusContainer={focusMdPreviewContainer}
      />
    </View>
  );
}
