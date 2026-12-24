import { effect, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ComparisonDiff as ReactComparisonDiff, MobileDiffData as ReactMobileDiffData } from "@/apps/MobileDiffDetail";
import { isDocumentVersions } from "@/components/views/files/documentVersions";
import type { PierreDiffViewerHandle } from "@/components/views/PierreDiffViewer";
import type { ContextExpansionRequest } from "@/components/views/pierreDiff/types";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { getLanguageFromExtension, isImageFile, isOfficePreviewFile } from "@/lib/toolHelpers";

import { t } from "../lib/i18n";
import { useGitCleanLine } from "../ported/components/views/git/useGitCleanLine";
import { Button } from "./button";
import { Icon } from "./icon";
import { OfficeDocumentDiff } from "./office-document-diff";
import { PierreDiffViewer } from "./pierre-diff-viewer";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SubmoduleDiffSummary } from "./submodule-diff-summary";
import { useWholeFileComment } from "./use-whole-file-comment";

export type MobileDiffData = ReactMobileDiffData;

export type ComparisonDiff = ReactComparisonDiff;

export type LineTarget = { line: number; side: "additions" | "deletions"; nonce: number };

export type WholeFileComment = {
  isOpen: boolean;
  toggle: () => void;
  cards: JSX.Element | null;
  editor: JSX.Element | null;
};

export type MobileChangesStateProps = {
  message: string;
  description?: string;
  loading?: boolean;
  icon?: boolean;
  testID?: string;
};

export type MobileCleanStateProps = {
  cleanLine?: string;
  testID?: string;
};

export type MobileDiffDetailProps = {
  path: string;
  previousPath?: string;
  subtitle?: string;
  diff: MobileDiffData | null;
  staged?: boolean;
  fileExists: boolean;
  unavailableReason?: "nested_repository" | "untracked_directory" | null;
  error?: string | null;
  onBack: () => void;
  onRetry?: () => void;
  onExpandContextRequest?: (request: ContextExpansionRequest) => void;
  pendingContextExpansion?: ContextExpansionRequest | null;
  contextLoading?: boolean;
  commentOrigin?: DiffCommentOrigin;
  commentLabel?: string;
  targetLine?: LineTarget | null;
  onTargetReached?: () => void;
  isReviewed?: boolean;
  onToggleReviewed?: () => void;
  wholeFileComment?: WholeFileComment;
  scrollToLineTarget?: (args: { viewer: PierreDiffViewerHandle | null; target: LineTarget; onReached?: () => void }) => void;
  testID?: string;
};

const HEADER_CLASS = "flex h-14 shrink-0 items-center gap-2 px-2";
const HEADER_BUTTON_CLASS =
  "relative size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:bg-interactive-hover";
const PHONE_TEXT = "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const HEADER_TITLE_CLASS = `text-[13.5px] leading-[20px] font-medium text-foreground ${PHONE_TEXT}`;

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

export function MobileChangesState(props: MobileChangesStateProps) {
  return (
    <View testID={props.testID} class="flex h-full items-center justify-center px-6">
      <View class="flex max-w-sm flex-col items-center gap-2">
        {props.loading ? <Icon name="loader-4" class="size-5 animate-spin text-muted-foreground" /> : null}
        {props.icon ? <Icon name="git-branch" class="size-6 text-muted-foreground" /> : null}
        <Text class={`text-center text-[13.5px] leading-[20px] font-semibold text-foreground ${PHONE_TEXT}`}>{props.message}</Text>
        {props.description ? <Text class={`text-center text-[12.5px] leading-[18px] text-muted-foreground ${PHONE_TEXT}`}>{props.description}</Text> : null}
      </View>
    </View>
  );
}

export function MobileCleanState(props: MobileCleanStateProps) {
  const line = useGitCleanLine(t("mobile.changes.cleanDescription"));
  return () => <MobileChangesState testID={props.testID} icon message={t("gitView.empty.cleanTitle")} description={props.cleanLine ?? line()} />;
}

export function MobileDiffDetail(props: MobileDiffDetailProps) {
  let viewer: PierreDiffViewerHandle | null = null;
  const language = () => getLanguageFromExtension(props.path) || "text";
  const ownFileComment = useWholeFileComment({
    get fileLabel() { return props.commentLabel ?? props.path; },
    get origin() { return props.commentOrigin; },
    testID: part(props.testID, "file-comment"),
  });
  const wholeFileComment = (): WholeFileComment => props.wholeFileComment ?? ownFileComment;
  const trimmedPath = () => (props.commentLabel ?? props.path).replace(/\/$/, "");
  const fileName = () => trimmedPath().slice(trimmedPath().lastIndexOf("/") + 1);
  const folder = () => {
    const lastSlash = trimmedPath().lastIndexOf("/");
    return lastSlash > 0 ? trimmedPath().slice(0, lastSlash) : null;
  };
  const location = () => (props.previousPath ? `${props.previousPath} → ${folder() ?? fileName()}` : folder());

  effect(() => {
    const target = props.targetLine;
    void props.diff;
    if (!target || !props.scrollToLineTarget) return;
    props.scrollToLineTarget({ viewer, target, onReached: props.onTargetReached });
  });

  const reviewLabel = () => (props.isReviewed ? t("diffView.actions.unmarkReviewed") : t("diffView.actions.markReviewed"));

  const body = (): JSX.Element => {
    const diff = props.diff;
    if (!props.fileExists) {
      return <MobileChangesState icon message={t("mobile.changes.diffDetail.missingTitle")} description={t("mobile.changes.diffDetail.missingDescription")} />;
    }
    if (props.unavailableReason === "nested_repository") {
      return <MobileChangesState icon message={t("diffView.unavailable.nestedRepositoryTitle")} description={t("diffView.unavailable.nestedRepositoryDescription")} />;
    }
    if (props.unavailableReason === "untracked_directory") {
      return <MobileChangesState icon message={t("diffView.unavailable.untrackedDirectoryTitle")} description={t("diffView.unavailable.untrackedDirectoryDescription")} />;
    }
    if (props.error) {
      return (
        <View testID={part(props.testID, "error")} class="flex h-full items-center justify-center px-6">
          <View class="flex max-w-sm flex-col items-center gap-3">
            <Text class="text-center text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">{t("mobile.changes.diffDetail.loadFailed")}</Text>
            <Text class="text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.error}</Text>
            <Button testID={part(props.testID, "retry")} size="sm" variant="outline" onPress={() => props.onRetry?.()} label={t("diffView.actions.retry")} />
          </View>
        </View>
      );
    }
    if (!diff) return <MobileChangesState loading message={t("diffView.state.loadingDiff")} />;
    if (diff.submodule) {
      return (
        <View class="p-3">
          <SubmoduleDiffSummary state={diff.submodule} staged={props.staged === true} />
        </View>
      );
    }
    if (diff.isBinary) return <MobileChangesState icon message={t("diffView.binary.unavailable")} />;
    if (isOfficePreviewFile(props.path) && isDocumentVersions(diff.original, diff.modified)) {
      return (
        <ScrollableOverlay outerClass="h-full" contentClass="p-3">
          <OfficeDocumentDiff
            filePath={props.path}
            original={diff.original}
            modified={diff.modified}
            renderText={(text: { original: string; modified: string }) => (
              <PierreDiffViewer
                original={text.original}
                modified={text.modified}
                language="text"
                fileName={props.path}
                commentOrigin={props.commentOrigin}
                ref={(handle: PierreDiffViewerHandle | null) => {
                  viewer = handle;
                }}
                renderSideBySide={false}
                wrapLines
                layout="inline"
              />
            )}
          />
        </ScrollableOverlay>
      );
    }
    if (props.previousPath && (diff.fileDiff ? diff.fileDiff.hunks.length === 0 : diff.original === diff.modified)) {
      return <MobileChangesState icon message={t("diffView.change.renamedFrom", { from: props.previousPath })} />;
    }
    if (isImageFile(props.path) && !diff.fileDiff) return <MobileChangesState icon message={t("mobile.changes.diffDetail.imageUnavailable")} />;
    return (
      <ScrollableOverlay outerClass="h-full" contentClass="p-3" useScrollShadow>
        <PierreDiffViewer
          original={diff.original}
          modified={diff.modified}
          fileDiff={diff.fileDiff}
          language={language()}
          fileName={props.path}
          commentLabel={props.commentLabel}
          commentOrigin={props.commentOrigin}
          ref={(handle: PierreDiffViewerHandle | null) => {
            viewer = handle;
          }}
          renderSideBySide={false}
          wrapLines
          layout="inline"
          onExpandContextRequest={props.onExpandContextRequest}
          pendingContextExpansion={props.pendingContextExpansion}
          contextLoading={props.contextLoading}
        />
      </ScrollableOverlay>
    );
  };

  return (
    <View testID={props.testID} class="flex h-full flex-col overflow-hidden bg-background text-foreground">
      <View testID={part(props.testID, "header")} class={`${HEADER_CLASS} border-b border-edge text-foreground`}>
        <View testID={part(props.testID, "back")} role="button" accessibilityLabel={t("header.actions.backAria")} onPress={() => props.onBack()} class={HEADER_BUTTON_CLASS}>
          <Icon name="arrow-left" class="size-5" />
        </View>
        <View class="min-w-0 flex-1 px-1">
          <Text testID={part(props.testID, "file")} class={`truncate text-start ${HEADER_TITLE_CLASS}`} style={{ writingDirection: "ltr" }}>
            {fileName()}
          </Text>
          <View testID={part(props.testID, "meta")} class="flex min-w-0 flex-row items-baseline gap-1.5">
            {location() ? (
              <Text class={`min-w-0 truncate text-start text-[12px] leading-[17px] text-muted-foreground ${PHONE_TEXT}`} style={{ writingDirection: "ltr" }}>
                {location()}
              </Text>
            ) : null}
            {location() && props.subtitle ? (
              <Text accessibilityElementsHidden class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground opacity-60">
                ·
              </Text>
            ) : null}
            {props.subtitle ? <Text class={`min-w-0 max-w-full shrink-0 truncate text-[12px] leading-[17px] text-muted-foreground ${PHONE_TEXT}`}>{props.subtitle}</Text> : null}
          </View>
        </View>
        <View
          testID={part(props.testID, "comment")}
          role="button"
          accessibilityLabel={t("inlineComment.actions.commentOnFile")}
          accessibilityState={{ selected: wholeFileComment().isOpen }}
          onPress={() => wholeFileComment().toggle()}
          class={`${HEADER_BUTTON_CLASS} ${wholeFileComment().isOpen ? "text-foreground" : "text-muted-foreground"}`}
        >
          <Icon name="chat-1" class="size-5" />
        </View>
        {props.fileExists && props.onToggleReviewed ? (
          <View
            testID={part(props.testID, "reviewed")}
            role="button"
            accessibilityLabel={reviewLabel()}
            accessibilityState={{ selected: props.isReviewed === true }}
            onPress={() => props.onToggleReviewed?.()}
            class={`${HEADER_BUTTON_CLASS} ${props.isReviewed ? "text-status-success" : "text-muted-foreground"}`}
          >
            {props.isReviewed ? <Icon name="checkbox-circle" class="size-5" /> : <Icon name="checkbox-blank-circle" class="size-5" />}
          </View>
        ) : null}
      </View>
      {wholeFileComment().cards}
      {wholeFileComment().editor}
      <View testID={part(props.testID, "body")} class="min-h-0 flex-1 overflow-hidden">
        {body()}
      </View>
    </View>
  );
}
