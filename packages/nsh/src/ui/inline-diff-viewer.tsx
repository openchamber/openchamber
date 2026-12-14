import { Text, View, computed } from "nsh";

import type { DiffData } from "@/components/views/diffView/types";
import { isDocumentVersions } from "@/components/views/files/documentVersions";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { getLanguageFromExtension, isImageFile, isOfficePreviewFile } from "@/lib/toolHelpers";

import { t } from "../lib/i18n";
import { OfficeDocumentDiff } from "./office-document-diff";
import { PierreDiffViewer } from "./pierre-diff-viewer";
import { StatusImage } from "./status-image";
import { SubmoduleDiffSummary } from "./submodule-diff-summary";

type ViewerProps = Parameters<typeof PierreDiffViewer>[0];

const META = "text-[12.5px] leading-[18px]";
const IMAGE_MAX_HEIGHT = 560;

function BinaryDiffPlaceholder(props: { testID?: string }) {
  return (
    <View testID={props.testID} class="rounded-lg border border-edge bg-background px-3 py-2">
      <Text class={`${META} text-muted-foreground`}>{t("diffView.binary.unavailable")}</Text>
    </View>
  );
}

function InlineImageDiffViewer(props: { filePath: string; diff: DiffData; renderSideBySide: boolean; testID?: string }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const hasOriginal = () => props.diff.original.length > 0;
  const hasModified = () => props.diff.modified.length > 0;
  const containerClass = () => (props.renderSideBySide ? "flex-row items-start justify-center gap-6" : "flex-col items-center gap-4");
  const imageContainerClass = () => (props.renderSideBySide ? "min-w-0 flex-1 flex-col items-center gap-2" : "flex-col items-center gap-2");
  const imageClass = "min-h-40 min-w-40 max-w-full items-center justify-center";
  const imgClass = () => (props.renderSideBySide ? `max-w-full max-h-[${IMAGE_MAX_HEIGHT}px]` : "max-w-full");
  return (
    <View testID={props.testID} class="w-full overflow-hidden p-4">
      <View class={containerClass()}>
        {hasOriginal() ? (
          <View testID={id("original")} class={imageContainerClass()}>
            <Text class={`${META} font-medium text-muted-foreground`}>{t("diffView.image.original")}</Text>
            <StatusImage
              src={props.diff.original}
              alt={t("diffView.image.originalAlt", { path: props.filePath })}
              variant="large"
              class={imageClass}
              imgClass={imgClass()}
            />
          </View>
        ) : null}
        {hasModified() ? (
          <View testID={id("modified")} class={imageContainerClass()}>
            <Text class={`${META} font-medium text-muted-foreground`}>
              {hasOriginal() ? t("diffView.image.modified") : t("diffView.image.new")}
            </Text>
            <StatusImage
              src={props.diff.modified}
              alt={t("diffView.image.modifiedAlt", { path: props.filePath })}
              variant="large"
              class={imageClass}
              imgClass={imgClass()}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export type InlineDiffViewerProps = {
  filePath: string;
  diff: DiffData;
  commentLabel?: string;
  commentOrigin?: DiffCommentOrigin;
  staged: boolean;
  renderSideBySide: boolean;
  wrapLines: boolean;
  hideWhitespace: boolean;
  suspended?: boolean;
  hunkActions?: ViewerProps["hunkActions"];
  onExpandContextRequest?: ViewerProps["onExpandContextRequest"];
  pendingContextExpansion?: ViewerProps["pendingContextExpansion"];
  contextLoading?: boolean;
  viewerRef?: ViewerProps["ref"];
  onFindWordRequest?: ViewerProps["onFindWordRequest"];
  onUnsavedCommentChange?: (unsaved: boolean) => void;
  testID?: string;
};

type DiffKind = "submodule" | "binary" | "office" | "image" | "text";

export function InlineDiffViewer(props: InlineDiffViewerProps) {
  const language = computed(() => getLanguageFromExtension(props.filePath) || "text");
  const kind = computed<DiffKind>(() => {
    if (props.diff.submodule) return "submodule";
    if (props.diff.isBinary) return "binary";
    if (isOfficePreviewFile(props.filePath) && isDocumentVersions(props.diff.original, props.diff.modified)) return "office";
    if (isImageFile(props.filePath)) return "image";
    return "text";
  });

  return (
    <>
      {kind() === "submodule" && props.diff.submodule ? (
        <SubmoduleDiffSummary testID={props.testID} state={props.diff.submodule} staged={props.staged} />
      ) : kind() === "binary" ? (
        <BinaryDiffPlaceholder testID={props.testID} />
      ) : kind() === "office" ? (
        <OfficeDocumentDiff
          testID={props.testID}
          filePath={props.filePath}
          original={props.diff.original}
          modified={props.diff.modified}
          renderText={(text: { original: string; modified: string }) => (
            <InlineDiffViewer
              filePath={props.filePath}
              diff={{ ...props.diff, original: text.original, modified: text.modified }}
              commentOrigin={props.commentOrigin}
              staged={props.staged}
              renderSideBySide={props.renderSideBySide}
              wrapLines={props.wrapLines}
              hideWhitespace={props.hideWhitespace}
              suspended={props.suspended}
              onUnsavedCommentChange={props.onUnsavedCommentChange}
            />
          )}
        />
      ) : kind() === "image" ? (
        <InlineImageDiffViewer testID={props.testID} filePath={props.filePath} diff={props.diff} renderSideBySide={props.renderSideBySide} />
      ) : (
        <View testID={props.testID} class="w-full">
          <PierreDiffViewer
            ref={props.viewerRef}
            original={props.diff.original}
            modified={props.diff.modified}
            fileDiff={props.diff.fileDiff}
            language={language()}
            fileName={props.filePath}
            commentLabel={props.commentLabel}
            commentOrigin={props.commentOrigin}
            renderSideBySide={props.renderSideBySide}
            wrapLines={props.wrapLines}
            hideWhitespace={props.hideWhitespace}
            layout="inline"
            suspended={props.suspended}
            hunkActions={props.hunkActions}
            onExpandContextRequest={props.onExpandContextRequest}
            pendingContextExpansion={props.pendingContextExpansion}
            contextLoading={props.contextLoading}
            onFindWordRequest={props.onFindWordRequest}
            onUnsavedCommentChange={props.onUnsavedCommentChange}
          />
        </View>
      )}
    </>
  );
}
