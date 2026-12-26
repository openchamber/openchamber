import { computed, Overlay, safeAreaInsets, Text, View, windowSize } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";

import type { GuestActionItem } from "@openchamber/sdk";
import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";
import type { MobileCommentDraftController } from "@/components/chat/composer/comment/mobileCommentDraft";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";
import type { GuestActionEntry } from "@/lib/guests/actions";
import type { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { FOCUS_FILL } from "./focus";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { SelectionHighlight } from "./selection-highlight";
import { SelectionCommentInput } from "./selection-comment-input";
import { Button } from "nsh/base";

import type { TextSelectionRect, TextSelectionReport, SelectionNoteInput } from "./text-selection-model";
import { createSelectionMenu } from "./text-selection-state";
import { createSelectionActions } from "./text-selection-actions";

export type { TextSelectionRect } from "./text-selection-model";

export type TextSelectionEvent =
  | ({ type: "selection" } & TextSelectionReport)
  | { type: "moved" }
  | { type: "typed"; text: string };

export type NativeTextSelection = {
  observe: (
    container: ViewRef,
    options: { answerSelection: boolean; frameSelections: boolean },
    listener: (event: TextSelectionEvent) => void,
  ) => () => void;
  measure: (container: ViewRef) => TextSelectionRect | null;
  hasSelection: (container: ViewRef) => boolean;
  clear: (container: ViewRef) => void;
  hold?: () => void;
  release?: () => void;
  lineRects?: (container: ViewRef) => readonly TextSelectionRect[] | null;
  captureAnchor?: (container: ViewRef) => ChatQuoteAnchor | null;
  boundary?: (container: ViewRef) => { top: number; bottom: number } | null;
};

export type MessageTTS = {
  isPlaying: boolean;
  play: (text: string, options?: { summarize?: boolean }) => Promise<void> | void;
  stop: () => void;
};

export type SelectionCommentDictation = {
  dictationKey: string;
  startDictationScope: () => void;
  closeDictation: () => void;
  adoptDictation: (key: string) => void;
};

export type SelectionCommentHandoffDraft = {
  plainText: string;
  markdownText: string;
  messageId: string | null;
  anchor: ChatQuoteAnchor;
  commentText: string;
  pastedImages: ReadonlyMap<string, File>;
  dictationKey: string;
};

export type SelectionCommentHandoff = (options: {
  handoffKey: string;
  messageId: string;
  readDraft: () => SelectionCommentHandoffDraft | null;
  restore: (draft: SelectionCommentHandoffDraft, rect: TextSelectionRect) => void;
}) => () => void;

export type ProjectRef = { id: string; path: string };

export type TextSelectionMenuProps = {
  containerRef: Accessor<ViewRef | null>;
  readingKey: string;
  canReadAloud: boolean;
  answerSelection?: boolean;
  frameSelections?: boolean;
  textSelection?: NativeTextSelection;
  currentSessionId?: string | null;
  columnPinned?: boolean;
  focusColumnInput?: () => void;
  setPendingInputText?: (text: string, mode: "append", sessionId: string | null) => void;
  requestBtwComposer?: (request: { parentSessionId: string; text: string }) => void;
  addDraft?: ReturnType<typeof useInlineCommentDraftStore.getState>["addDraft"];
  mobileCommentController?: Pick<MobileCommentDraftController, "getScope" | "open"> | null;
  mobileCommentActive?: boolean;
  messageTTS?: MessageTTS;
  selectionActions?: readonly GuestActionEntry[];
  runSelectionAction?: (entry: GuestActionEntry, item: GuestActionItem) => void;
  isVSCodeRuntime?: boolean;
  selectionDirectory?: string;
  currentProjectRef?: ProjectRef | null;
  summarizeSelectionForNotes?: (text: string, sessionId: string | null) => Promise<string>;
  createNote?: (project: ProjectRef, note: SelectionNoteInput) => Promise<boolean>;
  commentImagePaste?: CommentImagePaste;
  commentDictation?: SelectionCommentDictation;
  selectionCommentHandoff?: SelectionCommentHandoff;
  registerActiveSelectionToolbar?: (toolbar: { addToChat: () => void; dismiss: () => void }) => () => void;
  wrapMarkdownSelectionForChat?: (markdown: string) => string;
  createChatDraftIdentity?: (runtimeKey: string, directory: string | null | undefined, sessionId: string | null) => ChatDraftIdentity | null;
  testID?: string;
};

const GLASS = `bg-oc-glass-popover backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`;
const DESKTOP_BUTTON = `rounded-full px-3.5 py-1.5 text-sm font-medium leading-5 text-foreground transition-colors duration-150 hover:bg-interactive-hover ${FOCUS_FILL}`;
const MOBILE_BUTTON = "flex-row items-center gap-2 rounded-xl bg-foreground/[0.04] px-3 py-2.5 text-start text-sm font-medium leading-[17.5px] text-foreground transition-opacity duration-150 active:opacity-80";
const DIVIDER = "mx-0.5 h-5 w-px shrink-0 bg-interactive-border";

export function TextSelectionMenu(props: TextSelectionMenuProps) {
  const menu = createSelectionMenu(props);
  const {
    sessionId, hideMenu, isReading, commentMode, commentText, imagePaste, part, commentRects, isOpening, openComment, shown, isMobile,
    onMenuLayout, position, anchorVisible,
  } = menu;

  const menuActions = createSelectionActions(menu, props);
  const {
    handleOpenMobileComment, readAloudLabel, handleReadAloud, handleAskOpenChamber, isAddingToNotes, handleAddToNotes, actions,
    actionKey, runSelectionAction, replyButtons, shownReplies, handleAttachComment, onPressOutside,
  } = menuActions;

  const highlightOverlay = () => (
    <SelectionHighlight testID={part("highlight")} rects={commentMode() ? commentRects() : null} />
  );

  const mobileMenu = () => {
    const insets = safeAreaInsets();
    return (
      <View
        testID={props.testID}
        class={cx(
          "pointer-events-auto absolute start-3 end-3 z-50 mx-auto max-w-[420px] rounded-2xl p-2",
          GLASS,
          "transition-[opacity,transform] duration-200 ease-out",
          isOpening() ? "translate-y-[4px] opacity-0" : "translate-y-0 opacity-100",
        )}
        style={{ bottom: 8 + insets().bottom }}
      >
        <View class="flex-col gap-2">
          <View class="flex-row gap-2">
            <Button
              testID={part("comment")}
              role="button"
              focusable
              accessibilityLabel={t("chat.textSelection.actions.comment")}
              accessibilityDescription={t("chat.textSelection.title.commentOnSelection")}
              onPress={handleOpenMobileComment}
              class={cx(MOBILE_BUTTON, "flex-auto")}
            >
              <Icon name="chat-1" class="size-5 shrink-0" />
              <Text class="min-w-0 shrink whitespace-normal">{t("chat.textSelection.actions.comment")}</Text>
            </Button>
            {props.canReadAloud ? (
              <Button
                testID={part("read")}
                role="button"
                focusable
                accessibilityLabel={readAloudLabel()}
                onPress={handleReadAloud}
                class={cx(MOBILE_BUTTON, "flex-[1_0_auto]")}
              >
                <Icon name="volume-up" class={cx("size-5 shrink-0", isReading() && "text-primary-text")} />
                <Text class="min-w-0 shrink whitespace-normal">
                  {isReading() ? t("chat.textSelection.actions.stopReading") : t("chat.textSelection.actions.read")}
                </Text>
              </Button>
            ) : null}
          </View>
          <View class="flex-row flex-wrap gap-2">
            {sessionId() ? (
              <Button
                testID={part("ask")}
                role="button"
                focusable
                accessibilityLabel={t("chat.textSelection.actions.askOpenChamber")}
                accessibilityDescription={t("chat.textSelection.title.askOpenChamber")}
                onPress={handleAskOpenChamber}
                class={cx(MOBILE_BUTTON, "min-w-0 flex-[1_1_40%]")}
              >
                <Icon name="chat-ai-3" class="size-5 shrink-0" />
                <Text class="min-w-0 shrink whitespace-normal">{t("chat.textSelection.actions.askOpenChamber")}</Text>
              </Button>
            ) : null}
            {props.isVSCodeRuntime ? null : (
              <Button
                testID={part("notes")}
                role="button"
                focusable
                disabled={isAddingToNotes()}
                accessibilityLabel={t("chat.textSelection.actions.addToNotes")}
                accessibilityDescription={t("chat.textSelection.title.saveInsightToNotes")}
                onPress={() => void handleAddToNotes()}
                class={cx(MOBILE_BUTTON, "min-w-0 flex-[1_1_40%] disabled:opacity-60")}
              >
                {isAddingToNotes()
                  ? <Icon name="loader-4" testID={part("notes-loading")} class="size-5 shrink-0 animate-spin" />
                  : <Icon name="booklet" class="size-5 shrink-0" />}
                <Text class="min-w-0 shrink whitespace-normal">{t("chat.textSelection.actions.addToNotes")}</Text>
              </Button>
            )}
            {actions().map((entry) => (
              <Button
                testID={part(`action-${actionKey(entry)}`)}
                role="button"
                focusable
                accessibilityLabel={entry.action.label}
                onPress={() => runSelectionAction(entry)}
                class={cx(MOBILE_BUTTON, "min-w-0 flex-[1_1_40%]")}
              >
                <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="size-5 shrink-0" />
                <Text class="min-w-0 shrink whitespace-normal">{entry.action.label}</Text>
              </Button>
            ))}
            {replyButtons(true)}
          </View>
        </View>
      </View>
    );
  };

  const desktopButton = (name: string, label: string, title: string, onPress: () => void, children?: JSX.Element) => (
    <Button
      testID={part(name)}
      role="button"
      focusable
      accessibilityLabel={label}
      accessibilityDescription={title === label ? undefined : title}
      onPress={onPress}
      onPressDown={() => menu.holdPress(true)}
      onPressUp={() => menu.holdPress(false)}
      tooltip={rowTooltip(<Text>{title}</Text>, { testID: part(`${name}-tooltip`) })}
      class={DESKTOP_BUTTON}
    >
      {children ?? <Text>{label}</Text>}
    </Button>
  );

  const desktopPill = () => (
    <View
      testID={part("pill")}
      class={cx(
        "relative flex-row items-center whitespace-nowrap rounded-full p-1",
        GLASS,
        "transition-[opacity,transform] duration-200 ease-out",
        isOpening() ? "translate-y-[4px] opacity-0" : "translate-y-0 opacity-100",
      )}
    >
      {desktopButton("comment", t("chat.textSelection.actions.comment"), t("chat.textSelection.title.commentOnSelection"), () => openComment(""))}
      {sessionId() ? (
        <>
          <View testID={part("divider-ask")} class={DIVIDER} />
          {desktopButton("ask", t("chat.textSelection.actions.askOpenChamber"), t("chat.textSelection.title.askOpenChamber"), handleAskOpenChamber)}
        </>
      ) : null}
      {props.isVSCodeRuntime ? null : (
        <>
          <View testID={part("divider-notes")} class={DIVIDER} />
          <Button
            testID={part("notes")}
            role="button"
            focusable
            disabled={isAddingToNotes()}
            accessibilityLabel={t("chat.textSelection.actions.addToNotes")}
            accessibilityDescription={t("chat.textSelection.title.saveInsightToNotes")}
            onPress={() => void handleAddToNotes()}
            onPressDown={() => menu.holdPress(true)}
            onPressUp={() => menu.holdPress(false)}
            tooltip={rowTooltip(<Text>{t("chat.textSelection.title.saveInsightToNotes")}</Text>, { testID: part("notes-tooltip") })}
            class={cx(DESKTOP_BUTTON, "flex-row items-center gap-1.5 disabled:opacity-60")}
          >
            {isAddingToNotes() ? <Icon name="loader-4" testID={part("notes-loading")} class="size-4 animate-spin" /> : null}
            <Text class="whitespace-nowrap">{t("chat.textSelection.actions.addToNotes")}</Text>
          </Button>
        </>
      )}
      {actions().length > 0 ? <View testID={part("divider-actions")} class={DIVIDER} /> : null}
      {actions().map((entry) => (
        <Button
          testID={part(`action-${actionKey(entry)}`)}
          role="button"
          focusable
          accessibilityLabel={entry.action.label}
          onPress={() => runSelectionAction(entry)}
          onPressDown={() => menu.holdPress(true)}
          onPressUp={() => menu.holdPress(false)}
          tooltip={rowTooltip(<Text>{entry.action.label}</Text>, { testID: part(`action-${actionKey(entry)}-tooltip`) })}
          class={cx(
            "flex-row items-center rounded-full text-sm font-medium leading-5 text-foreground transition-colors duration-150 hover:bg-interactive-hover",
            FOCUS_FILL,
            entry.action.display === "icon" ? "size-8 justify-center" : "gap-1.5 px-3.5 py-1.5",
          )}
        >
          {entry.action.display === "icon" || entry.action.display === "both"
            ? <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="size-4" />
            : null}
          {entry.action.display === "icon" ? null : <Text class="whitespace-nowrap">{entry.action.label}</Text>}
        </Button>
      ))}
      {shownReplies().length > 0 ? (
        <>
          <View testID={part("divider-approve")} class={DIVIDER} />
          {replyButtons(false)}
        </>
      ) : null}
      {props.canReadAloud ? (
        <>
          <View testID={part("divider-read")} class={DIVIDER} />
          <Button
            testID={part("read")}
            role="button"
            focusable
            accessibilityLabel={readAloudLabel()}
            onPress={handleReadAloud}
            onPressDown={() => menu.holdPress(true)}
            onPressUp={() => menu.holdPress(false)}
            tooltip={rowTooltip(<Text>{readAloudLabel()}</Text>, { testID: part("read-tooltip") })}
            class={cx(
              "size-8 items-center justify-center rounded-full transition-colors duration-150 hover:bg-interactive-hover",
              FOCUS_FILL,
              isReading() ? "text-primary-text" : "text-foreground",
            )}
          >
            <Icon name="volume-up" class={cx("size-4", isReading() && "text-primary-text")} />
          </Button>
        </>
      ) : null}
    </View>
  );

  const commentInput = () => (
    <SelectionCommentInput
      testID={part("input")}
      value={commentText()}
      onChange={commentText.set}
      fieldKey={props.commentDictation?.dictationKey ?? props.readingKey}
      onSubmit={handleAttachComment}
      onCancel={hideMenu}
      imagePaste={imagePaste()}
      opening={isOpening()}
    />
  );

  const desktopShown = computed(() => shown() && !isMobile());
  const mobileShown = computed(() => shown() && isMobile());

  return (
    <>
      <If when={mobileShown()}>
        <Overlay class="pointer-events-none absolute inset-0" onPressOutside={onPressOutside}>
          <If when={commentMode()}>{highlightOverlay()}</If>
          <If when={!commentMode()}>{mobileMenu()}</If>
        </Overlay>
      </If>
      <If when={desktopShown()}>
        <Overlay class="pointer-events-none absolute inset-0" onPressOutside={onPressOutside}>
          {highlightOverlay()}
          <View
            testID={props.testID}
            class="pointer-events-auto absolute z-50"
            onLayout={({ bounds: { size } }) => onMenuLayout(size)}
            style={{
              left: position().x,
              ...(position().placement === "above" ? { bottom: windowSize().height - position().y } : { top: position().y }),
              visibility: anchorVisible() ? "visible" : "hidden",
            }}
          >
            <If when={commentMode()}>{commentInput()}</If>
            <If when={!commentMode()}>{desktopPill()}</If>
          </View>
        </Overlay>
      </If>
    </>
  );
}
