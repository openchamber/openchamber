import { computed, Text, View } from "nsh";

import type { GuestAttachItem } from "@/hooks/useGuestSurfaces";
import type { SourceControlProvider } from "@/lib/api/types";
import type { BtwSelection } from "@/stores/useBtwStore";
import { useConfigStore } from "@/stores/useConfigStore";
import type { PermissionModesLock } from "@/stores/usePermissionHookStore";
import type { PermissionMode } from "@/stores/utils/permissionAutoAccept";

import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { ComposerActionButtons, type ComposerActionButtonsProps } from "./composer-action-buttons";
import { ComposerAttachmentControls } from "./composer-attachment-controls";
import type { ComposerTrackerPicker } from "./composer-attachment-controls";
import { ComposerDictation } from "./composer-dictation";
import type { ComposerDictationProps } from "./composer-dictation";
import { Icon } from "./icon";
import { FOCUS_FILL } from "./focus";
import { KeepFieldFocus } from "./keep-field-focus";
import { ModelControls } from "./model-controls";
import type { ModelControlsProps } from "./model-controls";
import { PermissionAutoAcceptButton } from "./permission-auto-accept-button";
import { SessionGoalButton, SessionGoalObjectiveCounter } from "./session-goal-button";
import type { SessionGoalButtonProps } from "./session-goal-button";
import { Tooltip, useKeyboardHint } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { select } from "../state/bind";
import { t } from "../lib/i18n";

export type ComposerFooterProps = {
  isMobile: boolean;
  isVSCode: boolean;
  sessionId: string | null;
  directory?: string;
  newSessionDraftOpen: boolean;
  messageLength: number;
  radius: string;
  footerPaddingClass: string;
  footerGapClass: string;
  footerIconButtonClass: string;
  iconSizeClass: string;
  sendIconSizeClass: string;
  stopIconSizeClass: string;
  canSend: boolean;
  canAbort: boolean;
  offline?: boolean;
  canQueueFollowUp: boolean;
  hasContent: boolean;
  permissionMode: PermissionMode;
  isPermissionAutoAcceptInteractive: boolean;
  permissionModesLock: PermissionModesLock | null;
  dictationActive: boolean;
  onOpenSettings?: () => void;
  onPickLocalFiles: () => void;
  onOpenGitHubPicker: () => void;
  repositoryProvider?: SourceControlProvider | null;
  trackerPickers?: readonly ComposerTrackerPicker[];
  attachGuests?: readonly GuestAttachItem[];
  onOpenGuestAttach?: (guestId: string) => void;
  onOpenAttachSheet: () => void;
  onCyclePermissionMode: () => void;
  onPrimaryAction: () => void;
  onAbort: () => void;
  onStartDictation: () => void;
  onDictationInsert: (text: string) => void;
  onDictationInsertAndSend: (text: string) => void;
  onDictationSendStart: () => void;
  onDictationStart: () => void;
  onDictationContentHeightChange: (height: number | null) => void;
  onDictationActiveChange?: (active: boolean) => void;
  isBtw?: boolean;
  escapeStops?: boolean;
  modelSessionId?: string | null;
  btwSelection: BtwSelection;
  btwModelSelectorOpen?: boolean;
  onBtwModelSelectorOpenChange?: (open: boolean) => void;
  pinnedSelection?: BtwSelection | null;
  onRunInParallel?: () => void;
  parallelRun?: { runCount: number; launching: boolean; onLaunch: () => void } | null;
  waitingForOpenCode: boolean;
  dictationSupported?: boolean;
  dictationShortcut?: string;
  dictationProps?: Partial<ComposerDictationProps>;
  dictationOverlayOutside?: boolean;
  /**
   * The host's model controls props (selection, catalog, readiness and the selection writes, see
   * `ModelControls`), passed to the main composer's controls; absent, they read and write the config
   * store as React's do.
   */
  modelControlsProps?: Partial<ModelControlsProps>;
  /** The goal button's lifted props (`goal`, `goalCheckAvailable`, `armed`, ...), passed through. */
  goalProps?: Partial<SessionGoalButtonProps>;
  /** The Send button's label and tooltip when the host says why it cannot send (ComposerActionButtons' sendLabel). */
  sendLabel?: string;
  followUpBehavior?: ComposerActionButtonsProps["followUpBehavior"];
  testID?: string;
};

function OpenCodeStartupNote(props: { class?: string; testID?: string }) {
  return (
    <Text
      testID={props.testID}
      accessibilityLiveRegion="polite"
      accessibilityHint={t("chat.chatInput.waitingForOpenCodeHint")}
      tooltip={<Text>{t("chat.chatInput.waitingForOpenCodeHint")}</Text>}
      class={`min-w-0 truncate self-center text-[12px] leading-[17px] text-muted-foreground ${props.class ?? ""}`}
    >
      {t("chat.chatInput.waitingForOpenCode")}
    </Text>
  );
}

export function ComposerFooter(props: ComposerFooterProps) {
  const dictationEnabled = select(useConfigStore, (state) => state.dictationEnabled);
  const showDictation = computed(() => dictationEnabled() && (props.dictationSupported ?? false));
  const dictationControl = computed(() => props.isBtw ? "none" : !props.dictationOverlayOutside ? "field" : showDictation() ? "button" : "none");
  const mobileDictationShown = computed(() => !props.isBtw && showDictation());
  const parallelRun = computed(() => props.parallelRun);
  const isBtw = computed(() => props.isBtw === true);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const mobileActionClass = () => `${props.footerIconButtonClass} w-6`;
  const attachmentControls = (mobile: boolean) => (
    <ComposerAttachmentControls
      isVSCode={props.isVSCode}
      footerIconButtonClass={mobile ? mobileActionClass() : props.footerIconButtonClass}
      iconSizeClass={props.iconSizeClass}
      handlePickLocalFiles={props.onPickLocalFiles}
      openGitHubPicker={props.onOpenGitHubPicker}
      repositoryProvider={props.repositoryProvider}
      trackerPickers={props.trackerPickers}
      onOpenSettings={props.isBtw ? undefined : props.onOpenSettings}
      onOpenMobileSheet={mobile ? props.onOpenAttachSheet : undefined}
      attachGuests={props.attachGuests}
      onOpenGuestAttach={props.onOpenGuestAttach}
      filesOnly={props.isBtw ?? false}
    />
  );

  const permissionButton = (withTooltip: boolean) => (
    <KeepFieldFocus>
      <PermissionAutoAcceptButton
        footerIconButtonClass={withTooltip ? props.footerIconButtonClass : mobileActionClass()}
        iconSizeClass={props.iconSizeClass}
        isInteractive={props.isPermissionAutoAcceptInteractive}
        modesLock={props.permissionModesLock}
        permissionMode={props.permissionMode}
        handlePermissionModeCycle={props.onCyclePermissionMode}
        withTooltip={withTooltip || undefined}
        testID={partID("permission")}
      />
    </KeepFieldFocus>
  );

  const goal = (withTooltip: boolean) =>
    isBtw() ? null : (
      <>
        <SessionGoalButton
          sessionId={props.sessionId}
          directory={props.directory}
          draftOpen={props.newSessionDraftOpen}
          footerIconButtonClass={withTooltip ? props.footerIconButtonClass : mobileActionClass()}
          iconSizeClass={props.iconSizeClass}
          withTooltip={withTooltip || undefined}
          goal={props.goalProps?.goal}
          objectiveContent={props.goalProps?.objectiveContent}
          setSessionGoal={props.goalProps?.setSessionGoal}
          clearSessionGoal={props.goalProps?.clearSessionGoal}
          isMobile={props.isMobile}
          goalCheckAvailable={props.goalProps?.goalCheckAvailable}
          armed={props.goalProps?.armed}
          onArmedChange={props.goalProps?.onArmedChange}
          vscodeRuntime={props.goalProps?.vscodeRuntime}
          testID={props.goalProps?.testID}
        />
        <SessionGoalObjectiveCounter length={props.messageLength} armed={props.goalProps?.armed} />
      </>
    );

  const actionButtons = () => (
    <ComposerActionButtons
      isMobile={props.isMobile}
      footerIconButtonClass={props.footerIconButtonClass}
      sendIconSizeClass={props.sendIconSizeClass}
      stopIconSizeClass={props.stopIconSizeClass}
      canSend={props.canSend}
      canAbort={props.canAbort}
      offline={props.offline}
      canQueueFollowUp={props.canQueueFollowUp}
      hasContent={props.hasContent}
      currentSessionId={props.sessionId}
      newSessionDraftOpen={props.newSessionDraftOpen}
      onPrimaryAction={props.onPrimaryAction}
      onAbort={props.onAbort}
      escapeStops={props.escapeStops ?? false}
      sendLabel={props.sendLabel}
      followUpBehavior={props.followUpBehavior}
    />
  );

  const dictationHint = useKeyboardHint();
  const startDictation = () => (
    <KeepFieldFocus><Tooltip side="top" sideOffset={8} open={dictationHint.open()} content={<TooltipLabelWithShortcut label={t("chat.dictation.start")} shortcut={props.dictationShortcut ?? ""} />}>
      <TooltipPressable
        testID={partID("dictation-start")}
        {...dictationHint.events}
        role="button"
        accessibilityLabel={t("chat.dictation.start")}
        accessibilityState={{ disabled: props.dictationActive }}
        disabled={props.dictationActive}
        onPress={props.onStartDictation}
        class={`${FOCUS_FILL} ${props.footerIconButtonClass}`}
      >
        <Icon name="mic" class={`${props.iconSizeClass} text-current`} />
      </TooltipPressable>
    </Tooltip></KeepFieldFocus>
  );

  const mobileFooter = () => (
    <View class="w-full flex-row items-center justify-between gap-x-1.5">
      <View class="flex-row items-center gap-x-2 ps-1">
        {attachmentControls(true)}
        {permissionButton(false)}
        {goal(false)}
      </View>
      <View class="min-w-0 flex-row items-center justify-end gap-x-1">
        {props.waitingForOpenCode ? <OpenCodeStartupNote testID={partID("waiting")} /> : null}
        <View class="shrink-0 flex-row items-center gap-x-1">
          {mobileDictationShown() ? startDictation() : null}
          {actionButtons()}
        </View>
      </View>
    </View>
  );

  const modelMode = computed(() => props.parallelRun ? "parallel" : props.isBtw ? "btw" : props.pinnedSelection ? "pinned" : "standard");
  const model = () => props.modelControlsProps;
  const modelControls = () => {
    const mode = modelMode();
    // Every mode resolves the agent colours from the host (React's ModelControls reads them itself):
    // without them the agent glyph took the text colour.
    if (mode === "btw") {
      return (
        <ModelControls
          className="flex-1 min-w-0 justify-end"
          sessionId={props.modelSessionId ?? null}
          selection={props.btwSelection}
          rememberVariantPicks={false}
          agentColor={model()?.agentColor}
          restingAgentColor={model()?.restingAgentColor}
          modelSelectorOpen={props.btwModelSelectorOpen}
          onModelSelectorOpenChange={props.onBtwModelSelectorOpenChange}
        />
      );
    }
    if (mode === "pinned") {
      return <ModelControls className="flex-1 min-w-0 justify-end" sessionId={props.sessionId} selection={props.pinnedSelection ?? undefined} rememberVariantPicks
        catalogDirectory={model()?.catalogDirectory} modelsReadiness={model()?.modelsReadiness} agentsReadiness={model()?.agentsReadiness} agents={model()?.agents}
        favoriteModels={model()?.favoriteModels} recentModels={model()?.recentModels} hiddenModels={model()?.hiddenModels}
        agentColor={model()?.agentColor} restingAgentColor={model()?.restingAgentColor} />;
    }
    return (
      <ModelControls
        className={mode === "parallel" ? "flex-1 min-w-0" : "flex-1 min-w-0 justify-end"}
        agentOnly={mode === "parallel" || model()?.agentOnly}
        onRunInParallel={mode === "parallel" ? model()?.onRunInParallel : props.onRunInParallel}
        mobilePanel={model()?.mobilePanel}
        onMobilePanelChange={model()?.onMobilePanelChange}
        rememberVariantPicks={model()?.rememberVariantPicks}
        selection={model()?.selection}
        sessionId={model()?.sessionId}
        modelSelectorOpen={model()?.modelSelectorOpen}
        onModelSelectorOpenChange={model()?.onModelSelectorOpenChange}
        catalogDirectory={model()?.catalogDirectory}
        isMobile={model()?.isMobile}
        isVSCodeRuntime={model()?.isVSCodeRuntime}
        isDesktopShell={model()?.isDesktopShell}
        modelsReadiness={model()?.modelsReadiness}
        agentsReadiness={model()?.agentsReadiness}
        agents={model()?.agents}
        currentAgentName={model()?.currentAgentName}
        agentUnavailable={model()?.agentUnavailable}
        modelUnavailable={model()?.modelUnavailable}
        favoriteModels={model()?.favoriteModels}
        recentModels={model()?.recentModels}
        hiddenModels={model()?.hiddenModels}
        autoReady={model()?.autoReady}
        space={model()?.space}
        connectProvider={model()?.connectProvider}
        agentColor={model()?.agentColor}
        restingAgentColor={model()?.restingAgentColor}
        modelShortcut={model()?.modelShortcut}
        agentShortcut={model()?.agentShortcut}
        thinkingShortcut={model()?.thinkingShortcut}
        cycleAgentKeystroke={model()?.cycleAgentKeystroke}
        variantForModel={model()?.variantForModel}
        variantOrigin={model()?.variantOrigin}
        onSelectModel={model()?.onSelectModel}
        onSelectVariant={model()?.onSelectVariant}
        onRememberVariant={model()?.onRememberVariant}
        onSelectAgent={model()?.onSelectAgent}
        onFocusInput={model()?.onFocusInput}
        testID={model()?.testID}
      />
    );
  };

  const desktopFooter = () => {
    return (
      <>
        <View class={`shrink-0 flex-row items-center ${props.footerGapClass}`}>
          {attachmentControls(false)}
          {permissionButton(true)}
          {goal(true)}
        </View>
        <View class={`min-w-0 flex-1 flex-row items-center justify-end ${props.isVSCode ? `${props.footerGapClass} md:gap-x-3` : "gap-x-2"}`}>
          {props.waitingForOpenCode ? <OpenCodeStartupNote testID={partID("waiting")} class="shrink-0" /> : null}
          {modelControls()}
          {dictationControl() === "button" ? startDictation() : dictationControl() === "field" ? (
            <ComposerDictation
              {...(props.dictationProps ?? {})}
              radius={props.radius}
              isMobile={props.isMobile}
              footerIconButtonClass={props.footerIconButtonClass}
              footerPaddingClass={props.footerPaddingClass}
              iconSizeClass={props.iconSizeClass}
              sendIconSizeClass={props.sendIconSizeClass}
              onInsert={props.onDictationInsert}
              onInsertAndSend={props.onDictationInsertAndSend}
              onSendStart={props.onDictationSendStart}
              onStart={props.onDictationStart}
              onContentHeightChange={props.onDictationContentHeightChange}
              onActiveChange={props.onDictationActiveChange}
            />
          ) : null}
          {() => {
            const parallel = parallelRun();
            return parallel ? (
              <ComposerActionButtons
                isMobile={props.isMobile}
                footerIconButtonClass={props.footerIconButtonClass}
                sendIconSizeClass={props.sendIconSizeClass}
                stopIconSizeClass={props.stopIconSizeClass}
                canSend={props.canSend && parallel.runCount >= 2 && !parallel.launching}
                canAbort={false}
                offline={props.offline}
                canQueueFollowUp={false}
                hasContent={props.hasContent}
                currentSessionId={props.sessionId}
                newSessionDraftOpen={props.newSessionDraftOpen}
                onPrimaryAction={parallel.onLaunch}
                onAbort={props.onAbort}
                sendLabel={t("chat.parallel.runAria", { count: parallel.runCount })}
              />
            ) : actionButtons();
          }}
        </View>
      </>
    );
  };

  return (
    <View
      testID={props.testID}
      class={[
        "shrink-0 bg-transparent",
        props.footerPaddingClass,
        !props.isMobile && !props.isVSCode ? "pe-2" : "",
        props.isMobile ? "h-12 pe-3.5 flex-row items-center gap-x-1.5" : `flex-row items-center justify-between ${props.footerGapClass}`,
      ].join(" ")}
      style={{ borderBottomLeftRadius: Number.parseFloat(props.radius) || 0, borderBottomRightRadius: Number.parseFloat(props.radius) || 0 }}
    >
      {props.isMobile ? mobileFooter() : desktopFooter()}
    </View>
  );
}
