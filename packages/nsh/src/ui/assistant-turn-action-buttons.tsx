import { cleanup, computed, effect, platform, signal, Text, untracked, View, type ViewRef } from "nsh";

import { isMiniChatWindow } from "@/lib/miniChatWindow";
import { REWIND_MODES } from "@/components/chat/message/rewindModes";
import type { Session } from "@/lib/opencode/model";
import type { PendingSteerAction } from "@/sync/pending-steer-actions";
import type { ImageExportTarget } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { ArrowsMerge } from "./arrows-merge";
import { AskOtherModelsDialog } from "./ask-other-models-dialog";
import { AssistantCopyButton } from "./assistant-copy-button";
import { Button } from "./button";
import { cx } from "./class-names";
import { dialogOpen } from "./dialog/open-dialogs";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { areaHeldByMenu } from "./dropdown-menu/menu-held-area";
import { createShownFocus } from "./focus";
import { givenProps } from "./given-props";
import { Icon } from "./icon";
import { phoneSurface } from "../host/phone-surface";
import { touchType } from "../host/touch-type";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import type { IconName } from "./icon";
import { RewindMenu } from "./rewind-menu";
import { rowTooltip } from "./row-tooltip";
import { Tooltip } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";
import { useFooterSheetActions } from "./use-footer-sheet-actions";
import type { FooterSheetAction } from "./use-footer-sheet-actions";

export type AssistantTurnActionButtonsProps = {
  onCopyFooter: (() => void | boolean | Promise<void | boolean>) | undefined;
  hasCopyableText: boolean;
  isTouchContext: boolean;
  isFooterTTSPlaying: boolean;
  stopFooterTTS: () => void;
  isMiniChatSurface: boolean;
  isReviewSessionView: boolean;
  handleForkFromHere: () => void;
  handleForkClick: () => void;
  canShowMultiRunAction: boolean;
  turnId: string | undefined;
  handleAskOtherModels: () => void;
  handleForkMultiRun: () => void;
  onToggleContextPin: (() => void) | undefined;
  contextPinned: boolean | undefined;
  contextPinPending: boolean | undefined;
  inFooter?: boolean;
  footerMenuActions: FooterSheetAction[];
  askOtherModelsSession: Session | null;
  setAskOtherModelsSession: (session: Session | null) => void;
  /** Whether the branch or the more menu is open, so the footer keeps the group shown meanwhile. */
  onMenuOpenChange?: (open: boolean) => void;
  testID?: string;
};

const ROW_ACTION = "size-[26px] text-muted-foreground bg-transparent hover:bg-transparent hover:text-foreground active:bg-transparent focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-ring";
const ICON_BUTTON = "h-6 w-6 bg-transparent hover:bg-transparent active:bg-transparent focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-ring";
const FOOTER_SIZE = "size-[26px]";
const FOOTER_ICON = "size-[0.8125rem]";
const ITEM_TEXT = "text-[12.5px] leading-[18px]";
const TAKES_POINTER = { pointerEvents: "auto" } as const;
const IGNORES_POINTER = { pointerEvents: "none" } as const;
const MENU_ITEM = `h-[26px] ${ITEM_TEXT}`;

const STEER_ACTIONS = [
  { action: "edit", label: "chat.pendingSteer.action.edit", icon: "edit" },
  { action: "queue", label: "chat.pendingSteer.action.sendAfterReply", icon: "time" },
  { action: "delete", label: "chat.pendingSteer.action.delete", icon: "delete-bin" },
] as const satisfies ReadonlyArray<{ action: PendingSteerAction; label: string; icon: IconName }>;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function AnswerBranchItems(props: {
  onFork?: () => void;
  onStart?: () => void;
  onAsk?: () => void;
  onMultiRun?: () => void;
  testID?: string;
}) {
  return (
    <>
      {props.onFork ? <DropdownMenuItem testID={part(props.testID, "fork")} class={MENU_ITEM}
        icon="git-branch" label={t("chat.messageBody.actions.fork")} onSelect={props.onFork} /> : null}
      {props.onStart ? <DropdownMenuItem testID={part(props.testID, "new-session")} class={MENU_ITEM}
        icon="chat-new" label={t("chat.messageBody.actions.startNewSession")} onSelect={props.onStart} /> : null}
      {props.onAsk ? (
        <DropdownMenuItem testID={part(props.testID, "ask-others")} class={MENU_ITEM} onSelect={props.onAsk}>
          <ArrowsMerge class="size-3.5 text-muted-foreground" />
          <Text class={ITEM_TEXT}>{t("chat.messageBody.actions.askOtherModels")}</Text>
        </DropdownMenuItem>
      ) : null}
      {props.onMultiRun ? (
        <DropdownMenuItem testID={part(props.testID, "multi-run")} class={MENU_ITEM} onSelect={props.onMultiRun}>
          <ArrowsMerge class="size-3.5 text-muted-foreground" />
          <Text class={ITEM_TEXT}>{t("chat.messageBody.actions.startNewMultiRun")}</Text>
        </DropdownMenuItem>
      ) : null}
    </>
  );
}

function AnswerMoreItems(props: { actions: FooterSheetAction[]; testID?: string }) {
  return () => props.actions.map((action) => (
    <DropdownMenuItem
      testID={part(props.testID, `action-${action.id}`)}
      class={MENU_ITEM}
      accessibilityLabel={action.label}
      disabled={action.disabled}
      onSelect={action.onSelect}
    >
      <View class="size-4 shrink-0 items-center justify-center text-muted-foreground">{action.icon}</View>
      <Text class={ITEM_TEXT}>{action.label}</Text>
    </DropdownMenuItem>
  ));
}

export function AssistantTurnActionButtons(props: AssistantTurnActionButtonsProps) {
  const iconSize = () => (props.inFooter ? FOOTER_ICON : "size-4");
  let branchOpen = false;
  let moreOpen = false;
  const report = () => props.onMenuOpenChange?.(branchOpen || moreOpen);
  // Gone with a menu open: no close is reported, so the footer would keep the group shown.
  effect(() => () => {
    if (branchOpen || moreOpen) props.onMenuOpenChange?.(false);
  });
  return (
    <>
      {props.onCopyFooter ? (
        <AssistantCopyButton hasCopyableText={props.hasCopyableText} isTouchContext={props.isTouchContext} onCopyMessage={props.onCopyFooter}
          buttonClass={props.inFooter ? FOOTER_SIZE : undefined} iconClass={props.inFooter ? FOOTER_ICON : undefined} />
      ) : null}
      {props.isFooterTTSPlaying ? (
        <Tooltip sideOffset={6} content={<Text>{t("chat.messageBody.tts.stopSpeaking")}</Text>}>
          <Button
            testID={part(props.testID, "stop-speaking")}
            variant="ghost"
            size="icon"
            class={cx(ICON_BUTTON, props.inFooter && FOOTER_SIZE, "text-primary-text")}
            accessibilityLabel={t("chat.messageBody.tts.stopSpeaking")}
            onPress={props.stopFooterTTS}
          >
            <Icon name="volume-up" class={cx("text-primary-text", iconSize())} />
          </Button>
        </Tooltip>
      ) : null}
      {!props.isMiniChatSurface && !props.isReviewSessionView ? (
        <DropdownMenu
          align="end"
          testID={part(props.testID, "branch-menu")}
          onOpenChange={(open: boolean) => { branchOpen = open; report(); }}
          trigger={(
            <Tooltip sideOffset={6} content={<Text>{t("chat.messageBody.actions.branchMenu")}</Text>}>
              <Button
                testID={part(props.testID, "branch")}
                size="icon"
                variant="ghost"
                class={cx(ICON_BUTTON, props.inFooter && FOOTER_SIZE, "text-muted-foreground hover:text-foreground")}
                accessibilityLabel={t("chat.messageBody.actions.branchMenu")}
              >
                <Icon name="chat-forward" class={iconSize()} />
              </Button>
            </Tooltip>
          )}
        >
          <AnswerBranchItems
            testID={props.testID}
            onFork={props.handleForkFromHere}
            onStart={props.handleForkClick}
            onAsk={props.canShowMultiRunAction && props.turnId ? props.handleAskOtherModels : undefined}
            onMultiRun={props.canShowMultiRunAction ? props.handleForkMultiRun : undefined}
          />
        </DropdownMenu>
      ) : null}
      {props.onToggleContextPin && props.hasCopyableText ? (
        <Tooltip
          sideOffset={6}
          content={<Text>{t(props.contextPinned ? "chat.messageBody.actions.unpinContext" : "chat.messageBody.actions.pinContext")}</Text>}
        >
          <Button
            testID={part(props.testID, "pin")}
            variant="ghost"
            size="icon"
            class={cx(ICON_BUTTON, props.inFooter && FOOTER_SIZE, "hover:text-foreground", props.contextPinned ? "text-status-info" : "text-muted-foreground")}
            disabled={props.contextPinPending}
            pressed={props.contextPinned}
            accessibilityLabel={t(props.contextPinned ? "chat.messageBody.actions.unpinContext" : "chat.messageBody.actions.pinContext")}
            onPress={() => props.onToggleContextPin?.()}
          >
            <Icon name={props.contextPinned ? "pushpin-2-fill" : "pushpin-2"} class={iconSize()} />
          </Button>
        </Tooltip>
      ) : null}
      {props.footerMenuActions.length > 0 ? (
        <DropdownMenu
          align="end"
          testID={part(props.testID, "more-menu")}
          onOpenChange={(open: boolean) => { moreOpen = open; report(); }}
          trigger={(
            <Tooltip sideOffset={6} content={<Text>{t("chat.messageBody.actions.moreActions")}</Text>}>
              <Button
                testID={part(props.testID, "more")}
                size="icon"
                variant="ghost"
                class={cx(ICON_BUTTON, props.inFooter && FOOTER_SIZE, "text-muted-foreground hover:text-foreground")}
                accessibilityLabel={t("chat.messageBody.actions.moreActions")}
              >
                <Icon name="more" class={iconSize()} />
              </Button>
            </Tooltip>
          )}
        >
          <AnswerMoreItems actions={props.footerMenuActions} testID={props.testID} />
        </DropdownMenu>
      ) : null}
      {props.askOtherModelsSession && props.turnId ? (
        <AskOtherModelsDialog
          session={props.askOtherModelsSession}
          turnUserMessageId={props.turnId}
          open
          onOpenChange={(open: boolean) => {
            if (!open) props.setAskOtherModelsSession(null);
          }}
        />
      ) : null}
    </>
  );
}

export function TranscriptRowActions(props: {
  visible: boolean;
  prompt: boolean;
  timestamp?: string;
  answerTimestamp?: () => string;
  selected: boolean | null;
  onSelect?: () => void;
  copyIdentity: string;
  onCopy?: (inline: boolean) => Promise<boolean>;
  onCopyLink?: () => void;
  image?: { target: ImageExportTarget; share: () => Promise<void> };
  onSaveAsPlan?: () => void;
  planProjectAvailable?: boolean;
  onAskOtherModels?: () => void;
  onMultiRun?: () => void;
  onSnippet?: () => void;
  pinned: boolean;
  onPin?: () => Promise<void>;
  steer?: { readonly pending: boolean; run: (action: PendingSteerAction) => Promise<void> };
  onFork?: () => Promise<void>;
  onStartFromAnswer?: () => void;
  onRevert?: (files: boolean) => void;
  readAloud?: { playing: boolean; toggle: () => void };
}) {
  const menu = signal(false);
  const branch = signal(false);
  const rewind = signal(false);
  const focused = createShownFocus();
  const pinPending = signal(false);
  const touch = platform.idiom === "phone" || platform.idiom === "pad";
  // Selecting messages moves each row's checkbox into the column's gutter (Transcript's
  // SelectionMark); the row's own actions give way to it, as React's [data-message-selecting]
  // CSS hides them.
  const selecting = () => props.selected !== null;
  let selectionFrame = 0;
  const beginSelecting = () => {
    selectionFrame = requestAnimationFrame(() => props.onSelect?.());
  };
  cleanup(() => cancelAnimationFrame(selectionFrame));
  // React's row copy holds its check for two seconds and never touches the row's reveal state
  // (`userActions.tsx`), so copying writes no signal this row reads, and the list its button mounts
  // from follows only the row's message, not a rebuilt `onCopy` from the parent's next render.
  const copyRows = computed(() => [props.copyIdentity]);
  // React reveals the row actions on hover (group-hover); NSH only watched focus, so a pointer
  // resting on the row saw nothing and the More actions button could not be pressed at all.
  const hovered = signal(false);
  const shown = () => props.visible || menu() || branch() || rewind() || focused.shown() || hovered() || touch;
  const reveal = givenProps({
    get class() { return cx("flex-row items-center gap-1.5 transition-opacity duration-150", selecting() && "invisible", shown() ? "opacity-100" : "opacity-0"); },
    get accessibilityElementsHidden() { return !shown(); },
    get style() { return selecting() || !shown() ? IGNORES_POINTER : areaHeldByMenu() ? undefined : TAKES_POINTER; },
  });
  const pinLabel = () => t(props.pinned ? "chat.messageBody.actions.unpinContext" : "chat.messageBody.actions.pinContext");
  const pinIcon = () => props.pinned ? "pushpin-2-fill" : "pushpin-2";
  const pin = async () => {
    if (pinPending() || !props.onPin) return;
    pinPending.set(true);
    try { await props.onPin(); }
    finally { pinPending.set(false); }
  };
  const openFrom = (state: { set: (open: boolean) => void }) => (open: boolean) => {
    if (!open || !takesTooltipPress()) state.set(open);
  };
  const trigger = (icon: IconName, label: string) => (
    <Button variant="ghost" size="icon" class={ROW_ACTION} accessibilityLabel={label} closeOnLift tooltip={rowTooltip(label)}>
      <Icon name={icon} class="size-[0.8125rem]" />
    </Button>
  );
  const answerMoreItems = () => useFooterSheetActions({
    assistantPlanText: "",
    canUseProjectPlanActions: Boolean(props.onSaveAsPlan),
    currentProjectRef: props.planProjectAvailable,
    hasCopyableText: Boolean(props.onCopy),
    isFooterTTSPlaying: props.readAloud?.playing ?? false,
    playFooterTTS: () => undefined,
    stopFooterTTS: () => undefined,
    isMiniChatSurface: isMiniChatWindow(),
    isReviewSessionView: false,
    onCopyLink: props.onCopyLink,
    shareTurnAsImage: props.image?.share,
    imageExportTarget: props.image?.target,
    onSelectMessages: props.onSelect && beginSelecting,
    handleSaveAsPlanClick: () => props.onSaveAsPlan?.(),
    showMessageTTSButtons: Boolean(props.readAloud),
  }).filter(({ onPointerRow }) => !onPointerRow)
    .map((action) => (action.id === "tts" ? { ...action, onSelect: () => props.readAloud?.toggle() } : action));
  const sheet = signal(false);
  let sheetButton: ViewRef | null = null;
  const closeSheet = () => {
    sheet.set(false);
    requestAnimationFrame(() => { if (!untracked(dialogOpen)) sheetButton?.focus(); });
  };
  const sheetRow = (icon: IconName, label: string, run: () => void, disabled = false) => (
    <MobileSheetRow
      leading={<View class="size-4 shrink-0 items-center justify-center text-muted-foreground"><Icon name={icon} class="size-4" /></View>}
      label={label}
      disabled={disabled}
      onPress={() => { closeSheet(); run(); }}
    />
  );
  const inSheet = computed(() => touchType() || (!props.prompt && touch));
  return (
    <If when={inSheet()} else={
      <View class={props.prompt ? "h-8 flex-row items-center justify-end pt-2" : "min-h-[26px] min-w-0 shrink-0 flex-row items-center"}>
        <View
          {...reveal}
          onFocusIn={() => focused.set(true)}
          onFocusOut={() => focused.set(false)}
          onMouseEnter={() => hovered.set(true)}
          onMouseLeave={() => hovered.set(false)}
        >
          {props.timestamp ? props.prompt ? (
            <View class="me-1 flex-row items-center gap-1 text-muted-foreground"
              accessibilityLabel={t("contextTooltips.chat.messageTime", { time: props.timestamp })}>
              <Icon name="time" class="size-[0.8125rem]" accessibilityElementsHidden />
              <Text class={`${ITEM_TEXT} tabular-nums`}>{props.timestamp}</Text>
            </View>
          ) : <Text class={ITEM_TEXT}>{props.timestamp}</Text> : null}
          {props.onRevert ? <RewindMenu rowHint triggerClass={ROW_ACTION} iconClass="size-[0.8125rem]" onOpenChange={rewind.set} onRevert={props.onRevert} /> : null}
          {props.onCopy ? (
            <Each of={copyRows()} key={(identity: string) => identity}>
              {() => (
                <AssistantCopyButton
                  hasCopyableText
                  closeOnLift
                  isTouchContext={false}
                  buttonClass={ROW_ACTION}
                  iconClass="size-[0.8125rem]"
                  tooltipLabel={t(props.prompt ? "chat.messageBody.actions.copyMessage" : "chat.messageBody.actions.copyAnswer")}
                  onCopyMessage={() => props.onCopy?.(true) ?? false}
                />
              )}
            </Each>
          ) : null}
          {props.readAloud?.playing ? (
            <Tooltip sideOffset={6} content={<Text>{t("chat.messageBody.tts.stopSpeaking")}</Text>}>
              <Button variant="ghost" size="icon" class={ROW_ACTION}
                accessibilityLabel={t("chat.messageBody.tts.stopSpeaking")} onPress={() => props.readAloud?.toggle()}>
                <Icon name="volume-up" class="size-[0.8125rem] text-primary-text" />
              </Button>
            </Tooltip>
          ) : null}
          {!props.prompt && (props.onFork || props.onStartFromAnswer || props.onAskOtherModels || props.onMultiRun) ? (
            <DropdownMenu align="end" open={branch()} onOpenChange={openFrom(branch)}
              trigger={trigger("chat-forward", t("chat.messageBody.actions.branchMenu"))}>
              <AnswerBranchItems onFork={props.onFork} onStart={props.onStartFromAnswer} onAsk={props.onAskOtherModels} onMultiRun={props.onMultiRun} />
            </DropdownMenu>
          ) : null}
          {props.onPin && !props.prompt ? (
            <Tooltip sideOffset={6} content={<Text>{pinLabel()}</Text>}>
              <Button variant="ghost" size="icon" class={ROW_ACTION} pressed={props.pinned}
                disabled={pinPending()} accessibilityLabel={pinLabel()} onPress={() => void pin()}>
                <Icon name={pinIcon()} class="size-[0.8125rem]" />
              </Button>
            </Tooltip>
          ) : null}
          <DropdownMenu align="end" open={menu()} onOpenChange={openFrom(menu)} trigger={trigger("more", t("chat.messageBody.actions.moreActions"))}
            contentClass={props.prompt ? undefined : "min-w-[136px]"}>
            {props.prompt ? (
              <>
                {props.steer ? STEER_ACTIONS.map(({ action, label, icon }) => (
                  <DropdownMenuItem class={MENU_ITEM} icon={icon} label={t(label)} disabled={props.steer?.pending} onSelect={() => void props.steer?.run(action)} />
                )) : null}
                {props.onSnippet ? <DropdownMenuItem class={MENU_ITEM} icon="hashtag" label={t("snippets.quickCreate.action")} onSelect={props.onSnippet} /> : null}
                {props.onSelect ? <DropdownMenuItem class={MENU_ITEM} icon="checkbox-multiple" label={t("chat.messageSelection.action")} onSelect={beginSelecting} /> : null}
                {props.onPin ? <DropdownMenuItem class={MENU_ITEM} icon={pinIcon()} label={pinLabel()} disabled={pinPending()} onSelect={() => void pin()} /> : null}
                {props.onFork ? <DropdownMenuItem class={MENU_ITEM} icon="git-branch" label={t("chat.messageBody.actions.fork")} onSelect={() => void props.onFork?.()} /> : null}
              </>
            ) : <AnswerMoreItems actions={answerMoreItems()} />}
          </DropdownMenu>
        </View>
      </View>
    }>
      <View class={props.prompt ? `flex-row items-start justify-end ${phoneSurface() ? "h-11" : "h-8 pt-2"}` : "min-h-7 min-w-0 shrink-0 flex-row items-center"}>
        {selecting() ? null : (
          <Button ref={(node: ViewRef) => { sheetButton = node; }} variant="ghost" size="icon" class={`${props.prompt ? "h-[26px] w-[26px]" : "h-7 w-7"} shrink-0 text-muted-foreground`} accessibilityLabel={t("chat.messageBody.actions.moreActions")} onPress={() => sheet.set(true)}>
            <Icon name="more" class={props.prompt ? "size-[13px]" : "size-4"} />
          </Button>
        )}
        <MobileOverlayPanel open={sheet()} onClose={closeSheet} title={t("chat.messageBody.actions.moreActions")}>
          <If when={props.prompt ? props.timestamp : props.answerTimestamp?.()}>
            {(timestamp: () => string) => (
              <View class="mb-1 flex-row items-center gap-2.5 border-b border-oc-edge-muted px-2 pb-2 text-muted-foreground">
                <Icon name="time" class="size-4" />
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{timestamp()}</Text>
              </View>
            )}
          </If>
          {props.steer ? STEER_ACTIONS.map(({ action, label, icon }) => sheetRow(icon, t(label), () => void props.steer?.run(action), props.steer?.pending)) : null}
          {props.onCopy ? sheetRow("file-copy", t(props.prompt ? "chat.messageBody.actions.copyMessage" : "chat.messageBody.actions.copyAnswer"), () => void props.onCopy?.(false)) : null}
          {props.prompt ? (
            <>
              {props.onSnippet ? sheetRow("hashtag", t("snippets.quickCreate.action"), props.onSnippet) : null}
              {props.onSelect ? sheetRow("checkbox-multiple", t("chat.messageSelection.action"), props.onSelect) : null}
            </>
          ) : answerMoreItems().filter(({ id }) => id !== "pin-context" && id !== "fork-from-here" && id !== "fork").map((action) => (
            <MobileSheetRow
              leading={<View class="size-4 shrink-0 items-center justify-center text-muted-foreground">{action.icon}</View>}
              label={action.label}
              disabled={action.disabled}
              onPress={() => { closeSheet(); action.onSelect(); }}
            />
          ))}
          {props.onPin ? sheetRow(pinIcon(), pinLabel(), () => void pin(), pinPending()) : null}
          {props.onFork ? sheetRow("git-branch", t("chat.messageBody.actions.fork"), () => void props.onFork?.()) : null}
          {props.onStartFromAnswer ? sheetRow("chat-new", t("chat.messageBody.actions.startNewSession"), props.onStartFromAnswer) : null}
          {props.onRevert ? REWIND_MODES.map(({ label, files }) => sheetRow("arrow-go-back", t(label), () => props.onRevert?.(files))) : null}
        </MobileOverlayPanel>
      </View>
    </If>
  );
}
