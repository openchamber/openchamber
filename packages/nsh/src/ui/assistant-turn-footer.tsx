import { computed, signal, Text, untracked, View } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";

import { builtinAgentLabel } from "@/lib/agentLabel";
import type { TurnGroupingContext } from "@/components/chat/lib/turns/types";
import { useUIStore } from "@/stores/useUIStore";

import { locale, t } from "../lib/i18n";
import { select } from "../state/bind";
import { AgentModelIcon } from "./agent-model-icon";
import { Button } from "./button";
import { cx } from "./class-names";
import { unlessHeldByMenu } from "./dropdown-menu/menu-held-area";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import { ProviderLogo } from "./provider-logo";
import { rem } from "./root-size";
import { rowTooltip } from "./row-tooltip";
import { TurnChangedFilePills } from "./turn-changed-file-pills";
import { TooltipView } from "./tooltip";

const ACTION_GROUP_CLASS =
  "shrink-0 flex-row items-center gap-1.5 pointer-events-none opacity-0 transition-opacity duration-150 group-hover/message:opacity-100 has-focus-visible:opacity-100";
const ACTION_GROUP_POINTER = "group-hover/message:pointer-events-auto has-focus-visible:pointer-events-auto";

const META = "text-[12.5px] leading-[18px]";

const SEPARATOR = "·";

export type FooterSheetAction = {
  id: string;
  label: string;
  icon: JSX.Element;
  disabled?: boolean;
  onPointerRow?: true;
  onSelect: () => void;
};

export type AssistantTurnFooterProps = {
  footerFactsRef?: (ref: ViewRef) => void;
  footerModelName: string | undefined;
  footerProviderID: string | null | undefined;
  footerAgentName: string | undefined;
  footerEffortLabel: string | null;
  turnDurationText: string | undefined;
  footerTimestamp: string | null;
  alwaysShowMessageActions: boolean;
  isTouchContext: boolean;
  actionSheetOpen: boolean;
  setActionSheetOpen: (open: boolean) => void;
  actionButtons: JSX.Element;
  /** A menu of the action group is open: the group stays shown, as React's `has-[[data-popup-open]]` keeps it. */
  actionMenuOpen?: boolean;
  isMiniChatSurface: boolean;
  isLastAssistantInTurn: boolean;
  hasStopFinish: boolean;
  turnGroupingContext: TurnGroupingContext | undefined;
  onOpenTurnDiff?: (request: { file: string; turnId?: string }) => void;
  footerSheetActions: FooterSheetAction[];
  testID?: string;
};

export type AssistantTurnFooterFactsRowProps = {
  modelName: string | undefined;
  providerID: string | null | undefined;
  agentName: string | undefined;
  effortLabel: string | null;
  durationText: string | undefined;
  timestamp: string | null;
  factsRef?: (ref: ViewRef) => void;
  class?: string;
  factsClass: string;
  children?: JSX.Element;
  testID?: string;
};

const LOGO_AND_GAP_REM = 1.1875;
const EFFORT_GAP_REM = 0.25;

function naturalWidth(look: Accessor<string>) {
  const last = signal<{ look: string; width: number } | null>(null);
  return {
    width: () => {
      const known = last();
      return known?.look === look() ? known.width : null;
    },
    measured: (width: number) => {
      const now = untracked(look);
      const known = untracked(last);
      if (known?.look !== now || known.width !== width) last.set({ look: now, width });
    },
  };
}

export function AssistantTurnFooterFactsRow(props: AssistantTurnFooterFactsRowProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const rowWidth = signal<number | null>(null);
  const actionsWidth = signal(0);
  const durationWidth = signal(0);
  const agentLabel = () => {
    const name = props.agentName ?? "";
    return (locale() !== "en" && builtinAgentLabel(name, t)) || name;
  };
  const uiFont = select(useUIStore, (state) => state.uiFont);
  const uiFontWeight = select(useUIStore, (state) => state.uiFontWeight);
  const look = computed(() => JSON.stringify([props.modelName, props.effortLabel, props.agentName, agentLabel(), props.factsClass, rem(1), uiFont(), uiFontWeight()]));
  const model = naturalWidth(look);
  const effortFact = naturalWidth(look);
  const agent = naturalWidth(look);
  const fits = (facts: readonly (() => number | null)[]) => {
    const row = rowWidth();
    if (!props.modelName || row === null) return true;
    let taken = rem(LOGO_AND_GAP_REM) + (props.durationText ? durationWidth() : 0) + actionsWidth();
    for (const fact of facts) {
      const width = fact();
      if (width === null) return true;
      taken += width;
    }
    return taken <= row + 1;
  };
  const showsEffort = computed(() => fits([model.width, ...(props.agentName ? [agent.width] : []), ...(props.effortLabel ? [effortFact.width] : [])]));
  const showsAgent = computed(() => showsEffort() || fits([model.width, agent.width]));
  const mayHide = computed(() => Boolean(props.effortLabel && showsEffort()) || Boolean(props.agentName && showsAgent()));

  const logo = () => props.providerID ? (
    <ProviderLogo
      providerId={props.providerID}
      alt=""
      fallback={<AgentModelIcon agentName={props.agentName} />}
      tint
      class="size-[0.8125rem] shrink-0 text-muted-foreground"
    />
  ) : (
    <AgentModelIcon agentName={props.agentName} />
  );
  const effort = () => <Text testID={part("effort")} class="-ms-0.5 shrink-0 whitespace-nowrap opacity-60"
    onLayout={({ bounds }) => effortFact.measured(bounds.size.width + rem(EFFORT_GAP_REM))}>{`/ ${props.effortLabel}`}</Text>;
  const separator = () => <Text class="opacity-60" accessibilityElementsHidden>{SEPARATOR}</Text>;

  return (
    <View class={cx("min-w-0 flex-row items-center", props.class)} onLayout={({ bounds }) => rowWidth.set(bounds.size.width)}>
      <View
        testID={part("facts")}
        ref={(ref: ViewRef) => props.factsRef?.(ref)}
        class={cx("relative min-w-0 shrink flex-row items-center overflow-hidden whitespace-nowrap text-muted-foreground", props.factsClass)}
      >
        {() => {
          look();
          return (
            <>
              {props.modelName ? (
                <View testID={part("model")} class="min-w-0 shrink flex-row items-center gap-1.5">
                  {logo()}
                  <Text
                    class={mayHide() ? "shrink-0 whitespace-nowrap" : "shrink truncate whitespace-nowrap"}
                    onLayout={mayHide() ? ({ bounds }) => model.measured(bounds.size.width) : undefined}
                  >{props.modelName}</Text>
                  {props.effortLabel && showsEffort() ? effort() : null}
                </View>
              ) : null}
              {props.agentName && showsAgent() ? (
                <View testID={part("agent")} class="shrink-0 flex-row items-center gap-1.5 ps-1.5" onLayout={({ bounds }) => agent.measured(bounds.size.width)}>
                  {separator()}
                  <Text class="whitespace-nowrap">{agentLabel()}</Text>
                </View>
              ) : null}
            </>
          );
        }}
        {props.durationText ? (
          <TooltipView
            closeOnLift
            testID={part("duration")}
            class="shrink-0 flex-row items-center gap-1.5 ps-1.5"
            onLayout={({ bounds }) => durationWidth.set(bounds.size.width)}
            tooltip={props.timestamp ? rowTooltip(props.timestamp, { testID: part("timestamp-tooltip") }) : undefined}
          >
            {props.modelName || props.agentName ? separator() : null}
            <Text class="whitespace-nowrap tabular-nums">{props.durationText}</Text>
          </TooltipView>
        ) : null}
      </View>
      <View class="shrink-0 flex-row items-center ps-3" onLayout={({ bounds }) => actionsWidth.set(bounds.size.width)}>
        {props.children}
      </View>
    </View>
  );
}

export function AssistantTurnFooter(props: AssistantTurnFooterProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const touchActions = () => props.alwaysShowMessageActions || props.isTouchContext;
  const moreButton = () => (
    <Button
      testID={part("more")}
      variant="ghost"
      size="icon"
      class="h-7 w-7 shrink-0 bg-transparent text-muted-foreground hover:bg-transparent hover:text-foreground active:bg-transparent focus-visible:ring-2 focus-visible:ring-ring"
      accessibilityLabel={t("chat.messageBody.actions.moreActions")}
      onPress={() => props.setActionSheetOpen(true)}
    >
      <Icon name="more" class="size-4" />
    </Button>
  );

  const sheet = () => (
    <MobileOverlayPanel
      testID={part("sheet")}
      open={props.actionSheetOpen}
      onClose={() => props.setActionSheetOpen(false)}
      title={t("chat.messageBody.actions.moreActions")}
      closeLabel={t("dialog.common.actions.close")}
    >
      {props.footerTimestamp ? (
        <View testID={part("sheet-timestamp")} class="mb-1 flex-row items-center gap-2.5 border-b border-edge-muted px-2 pb-2 text-muted-foreground">
          <Icon name="time" class="size-4" />
          <Text class={META}>{props.footerTimestamp}</Text>
        </View>
      ) : null}
      {props.footerSheetActions.map((action) => (
        <MobileSheetRow
          testID={part(`sheet-${action.id}`)}
          disabled={action.disabled}
          leading={<View class="size-4 shrink-0 items-center justify-center text-muted-foreground">{action.icon}</View>}
          onPress={() => {
            props.setActionSheetOpen(false);
            action.onSelect();
          }}
          label={action.label}
        />
      ))}
    </MobileOverlayPanel>
  );

  return (
    <View testID={props.testID} class="mt-2 mb-1 flex-col gap-y-1.5">
      <AssistantTurnFooterFactsRow
        testID={props.testID}
        factsRef={props.footerFactsRef}
        factsClass={META}
        modelName={props.footerModelName}
        providerID={props.footerProviderID}
        agentName={props.footerAgentName}
        effortLabel={props.footerEffortLabel}
        durationText={props.turnDurationText}
        timestamp={props.footerTimestamp}
      >
        {touchActions() ? moreButton() : <View testID={part("actions")} class={cx(ACTION_GROUP_CLASS, unlessHeldByMenu(ACTION_GROUP_POINTER), props.actionMenuOpen && "opacity-100")}>{props.actionButtons}</View>}
      </AssistantTurnFooterFactsRow>
      {!props.isMiniChatSurface && props.isLastAssistantInTurn && props.hasStopFinish ? (
        <View testID={part("changes")} class="flex-row flex-wrap items-center gap-x-2.5 gap-y-1">
          <TurnChangedFilePills
            testID={part("changed-file")}
            files={props.turnGroupingContext?.changedFiles}
            turnId={props.turnGroupingContext?.snapshotTurnId}
            isLatestTurn={props.turnGroupingContext?.isLatestTurn === true}
            onOpenTurnDiff={props.onOpenTurnDiff}
          />
        </View>
      ) : null}
      {sheet()}
    </View>
  );
}
