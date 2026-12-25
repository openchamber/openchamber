import { effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { AIHighlightsBox } from "./ai-highlights-box";
import { Button } from "./button";
import { CommitInput } from "./commit-input";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";

type CommitAction = "commit" | "commitAndPush" | null;

export type CommitSectionProps = {
  stagedCount: number;
  commitMessage: string;
  onCommitMessageChange: (value: string) => void;
  generatedHighlights: string[];
  onInsertHighlights: (highlights: string[]) => void;
  onGenerateMessage: () => void;
  isGeneratingMessage: boolean;
  onCommit: () => void;
  onCommitAndPush: () => void;
  commitAction: CommitAction;
  networkOperationBlocked?: boolean;
  hasPendingIndexMutation?: boolean;
  gitmojiEnabled: boolean;
  onOpenGitmojiPicker: () => void;
  collapsible?: boolean;
  repositoryName?: string | null;
  isMobile?: boolean;
  hasTouchInput?: boolean;
  inSpace?: boolean;
  testID?: string;
};

const TITLE = "text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
const PHONE_TITLE = "text-[16px] leading-[23px] font-semibold text-foreground";
const PHONE_META = "text-[16px] leading-[23px] text-muted-foreground";
const LABELS_HIDDEN_AT = 304;
const PUSH_LABEL_HIDDEN_AT = 352;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function ButtonTooltip(props: { label: string; class?: string; children: JSX.Element }) {
  return (
    <Tooltip content={<Text>{props.label}</Text>} sideOffset={8} triggerClass={`shrink-0 ${props.class ?? ""}`}>
      {props.children}
    </Tooltip>
  );
}

export function CommitSection(props: CommitSectionProps) {
  const formFocused = signal(false);
  const collapsePreference = signal<"auto" | "open" | "collapsed">("auto");
  const actionsWidth = signal(Infinity);
  let previousStagedCount = props.stagedCount;
  const id = props.testID;

  effect(() => {
    const stagedCount = props.stagedCount;
    untracked(() => {
      if (previousStagedCount === stagedCount) return;
      const before = previousStagedCount;
      previousStagedCount = stagedCount;
      if (before === 0 && stagedCount > 0) collapsePreference.set("open");
      else if (before > 0 && stagedCount === 0 && !props.commitMessage.trim() && props.generatedHighlights.length === 0) collapsePreference.set("auto");
    });
  });

  return () => {
    const stagedCount = props.stagedCount;
    const title = props.repositoryName ? t("gitView.commit.titleInRepository", { name: props.repositoryName }) : t("gitView.commit.title");
    const hasStagedFiles = stagedCount > 0;
    const hasMessage = props.commitMessage.trim().length > 0;
    const canCommit = hasMessage && hasStagedFiles && props.commitAction === null && props.hasPendingIndexMutation !== true;
    const isMobile = props.isMobile === true;
    const titleClass = isMobile ? PHONE_TITLE : TITLE;
    const metaClass = isMobile ? PHONE_META : META;
    const empty = !hasStagedFiles && !hasMessage && props.generatedHighlights.length === 0;
    const commitBlockedHint = !hasStagedFiles
      ? t("contextTooltips.git.stageFilesFirst")
      : !hasMessage
        ? t("contextTooltips.git.writeMessageFirst")
        : null;
    const stagedSummary = hasStagedFiles ? t("gitView.commit.stagedCountSummary", { count: stagedCount }) : t("gitView.commit.stageFilesHint");

    if (isMobile && !formFocused() && empty) {
      return (
        <View testID={id} class="flex-row items-baseline gap-2">
          <Text testID={part(id, "title")} role="header" class={`min-w-0 max-w-[70%] shrink-0 truncate ${titleClass}`}>
            {title}
          </Text>
          <Text testID={part(id, "summary")} class={`min-w-0 shrink truncate ${metaClass}`}>
            {t("gitView.commit.stageFilesHint")}
          </Text>
        </View>
      );
    }

    const isDesktopCollapsed =
      props.collapsible === true && !isMobile && (collapsePreference() === "collapsed" || (collapsePreference() === "auto" && !formFocused() && empty));

    if (isDesktopCollapsed) {
      return (
        <View
          testID={id}
          role="button"
          accessibilityState={{ expanded: false }}
          onPress={() => collapsePreference.set("open")}
          class="w-full flex-row items-center gap-2 py-2 text-muted-foreground transition-colors hover:text-foreground"
        >
          <Text testID={part(id, "title")} class={`min-w-0 shrink truncate ${titleClass}`}>
            {title}
          </Text>
          <Text testID={part(id, "summary")} class={`min-w-0 flex-1 truncate ${metaClass}`}>
            {stagedSummary}
          </Text>
          <Icon name="arrow-up-s" class="size-4 shrink-0 opacity-70" />
        </View>
      );
    }

    const width = actionsWidth();
    const labelsShown = width > LABELS_HIDDEN_AT;
    const pushLabelShown = width > PUSH_LABEL_HIDDEN_AT;
    const actionPadding = labelsShown ? "" : "px-2";
    const busy = props.isGeneratingMessage;

    return (
      <View
        testID={id}
        class="rounded-none border-0 bg-transparent"
        onFocusIn={() => formFocused.set(true)}
        onFocusOut={() => formFocused.set(false)}
      >
        <View class="w-full flex-row items-center gap-2 px-0 pt-2 pb-1">
          <Text testID={part(id, "title")} role="header" class={`min-w-0 shrink truncate ${titleClass}`}>
            {title}
          </Text>
          <Text testID={part(id, "summary")} class={`min-w-0 flex-1 truncate ${metaClass}`}>
            {stagedSummary}
          </Text>
          {props.collapsible && !isMobile ? (
            <View
              testID={part(id, "collapse")}
              role="button"
              accessibilityLabel={t("gitView.commit.collapseAria")}
              onPress={() => collapsePreference.set("collapsed")}
              class="size-6 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
            >
              <Icon name="arrow-down-s" class="size-4" />
            </View>
          ) : null}
        </View>

        <View class="flex-col gap-3 px-0 pt-1 pb-3">
          <AIHighlightsBox highlights={props.generatedHighlights} onInsert={props.onInsertHighlights} />

          <CommitInput
            value={props.commitMessage}
            onChange={props.onCommitMessageChange}
            onSubmit={() => {
              if (canCommit && !busy) props.onCommit();
            }}
            placeholder={t("gitView.commit.messagePlaceholder")}
            disabled={props.commitAction !== null}
            hasTouchInput={props.hasTouchInput === true}
            isMobile={isMobile}
          />

          {props.gitmojiEnabled ? (
            <ButtonTooltip label={t("contextTooltips.git.addGitmoji")} class="self-start">
              <Button testID={part(id, "gitmoji")} variant="outline" size="sm" onPress={props.onOpenGitmojiPicker}>
                <Icon name="emotion-happy" class="size-4" />
                <Text>{t("gitView.commit.addGitmoji")}</Text>
              </Button>
            </ButtonTooltip>
          ) : null}

          <View testID={part(id, "actions")} class="min-w-0 flex-row items-center gap-2" onLayout={(event) => actionsWidth.set(event.bounds.size.width)}>
            <ButtonTooltip label={hasStagedFiles ? t("gitView.commit.generateAria") : t("contextTooltips.git.stageFilesFirst")}>
              <Button
                testID={part(id, "generate")}
                variant="outline"
                size="sm"
                onPress={props.onGenerateMessage}
                disabled={busy || props.commitAction !== null || props.hasPendingIndexMutation === true || stagedCount === 0}
                accessibilityLabel={t("gitView.commit.generateAria")}
                class={actionPadding}
              >
                {busy ? <Icon name="loader-4" class="size-4 animate-spin" /> : <Icon name="ai-generate-2" class="size-4 text-primary" />}
                {labelsShown ? <Text>{t("gitView.commit.generate")}</Text> : null}
              </Button>
            </ButtonTooltip>

            <View class="flex-1" />

            <ButtonTooltip label={commitBlockedHint ?? t("contextTooltips.git.commit")}>
              <Button
                testID={part(id, "commit")}
                size="sm"
                variant="outline"
                onPress={() => props.onCommit()}
                disabled={!canCommit || busy}
                accessibilityLabel={t("gitView.commit.commitAria")}
                class={`whitespace-nowrap ${actionPadding}`}
              >
                <Icon name={props.commitAction === "commit" ? "loader-4" : "git-commit"} class={props.commitAction === "commit" ? "size-4 animate-spin" : "size-4"} />
                {labelsShown ? <Text>{props.commitAction === "commit" ? t("gitView.commit.committing") : t("gitView.commit.commit")}</Text> : null}
              </Button>
            </ButtonTooltip>

            {props.inSpace ? null : isMobile ? (
              <Tooltip content={<Text>{t("gitView.commit.push")}</Text>} side="top" triggerClass="shrink-0">
                <Button
                  testID={part(id, "push")}
                  variant="default"
                  size="sm"
                  onPress={() => props.onCommitAndPush()}
                  disabled={!canCommit || busy || props.networkOperationBlocked === true}
                  accessibilityLabel={t("gitView.commit.pushAria")}
                  class="h-7 w-7 p-0"
                >
                  {props.commitAction === "commitAndPush" ? <Icon name="loader-4" class="size-4 animate-spin" /> : <Icon name="arrow-up" class="size-3.5" />}
                </Button>
              </Tooltip>
            ) : (
              <ButtonTooltip label={commitBlockedHint ?? t("contextTooltips.git.commitAndSync")}>
                <Button
                  testID={part(id, "push")}
                  size="sm"
                  variant="default"
                  onPress={() => props.onCommitAndPush()}
                  disabled={!canCommit || busy || props.networkOperationBlocked === true}
                  accessibilityLabel={t("gitView.commit.pushAria")}
                  class={actionPadding}
                >
                  {props.commitAction === "commitAndPush" ? <Icon name="loader-4" class="size-4 animate-spin" /> : <Icon name="arrow-up" class="size-3.5" />}
                  {labelsShown && pushLabelShown ? (
                    <Text>{props.commitAction === "commitAndPush" ? t("gitView.commit.pushing") : t("gitView.commit.push")}</Text>
                  ) : null}
                </Button>
              </ButtonTooltip>
            )}
          </View>
        </View>
      </View>
    );
  };
}
