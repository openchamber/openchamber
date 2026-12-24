import { computed, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { builtinAgentLabel } from "@/lib/agentLabel";
import type { TurnGroupingContext } from "@/components/chat/lib/turns/types";

import { locale, t } from "../lib/i18n";
import { AgentModelIcon } from "./agent-model-icon";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import { ProviderLogo } from "./provider-logo";
import { rowTooltip } from "./row-tooltip";
import { TurnChangedFilePills } from "./turn-changed-file-pills";

const ACTION_GROUP_CLASS =
  "shrink-0 flex-row items-center gap-1.5 pointer-events-none opacity-0 transition-opacity duration-150 group-hover/message:pointer-events-auto group-hover/message:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100";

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

export function AssistantTurnFooterFactsRow(props: AssistantTurnFooterFactsRowProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const rowWidth = signal<number | null>(null);
  const actionsWidth = signal(0);
  const keptWidth = signal(0);
  const effortWidth = signal(0);
  const agentWidth = signal(0);
  const agentLabel = () => {
    const name = props.agentName ?? "";
    return (locale() !== "en" && builtinAgentLabel(name, t)) || name;
  };
  const fits = (width: number) => {
    const row = rowWidth();
    return !props.modelName || row === null || width <= row - actionsWidth() + 1;
  };
  const showsEffort = computed(() => fits(keptWidth() + (props.agentName ? agentWidth() : 0) + effortWidth()));
  const showsAgent = computed(() => showsEffort() || fits(keptWidth() + agentWidth()));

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
  const effort = () => <Text testID={part("effort")} class="-ms-0.5 shrink-0 whitespace-nowrap opacity-60">{`/ ${props.effortLabel}`}</Text>;
  const separator = () => <Text class="opacity-60" accessibilityElementsHidden>{SEPARATOR}</Text>;

  const widths = () => (
    <View accessibilityElementsHidden class="invisible pointer-events-none absolute start-0 top-0 flex-row items-center">
      <View class="shrink-0 flex-row items-center" onLayout={({ bounds }) => keptWidth.set(bounds.size.width)}>
        <Text class="shrink-0 whitespace-nowrap ps-[19px]">{props.modelName}</Text>
        {props.durationText ? (
          <View class="shrink-0 flex-row items-center gap-1.5 ps-1.5">
            <Text>{SEPARATOR}</Text>
            <Text class="whitespace-nowrap tabular-nums">{props.durationText}</Text>
          </View>
        ) : null}
      </View>
      {props.effortLabel ? (
        <View class="shrink-0 ps-1" onLayout={({ bounds }) => effortWidth.set(bounds.size.width)}>
          <Text class="whitespace-nowrap">{`/ ${props.effortLabel}`}</Text>
        </View>
      ) : null}
      {props.agentName ? (
        <View class="shrink-0 flex-row items-center gap-1.5 ps-1.5" onLayout={({ bounds }) => agentWidth.set(bounds.size.width)}>
          <Text>{SEPARATOR}</Text>
          <Text class="whitespace-nowrap">{agentLabel()}</Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <View class={cx("min-w-0 flex-row items-center", props.class)} onLayout={({ bounds }) => rowWidth.set(bounds.size.width)}>
      <View
        testID={part("facts")}
        ref={(ref: ViewRef) => props.factsRef?.(ref)}
        class={cx("relative min-w-0 shrink flex-row items-center overflow-hidden whitespace-nowrap text-muted-foreground", props.factsClass)}
      >
        {props.modelName && (props.effortLabel || props.agentName) ? widths() : null}
        {props.modelName ? (
          <View testID={part("model")} class="min-w-0 shrink flex-row items-center gap-1.5">
            {logo()}
            <Text class="shrink truncate whitespace-nowrap">{props.modelName}</Text>
            {props.effortLabel && showsEffort() ? effort() : null}
          </View>
        ) : null}
        {props.agentName && showsAgent() ? (
          <View testID={part("agent")} class="shrink-0 flex-row items-center gap-1.5 ps-1.5">
            {separator()}
            <Text class="whitespace-nowrap">{agentLabel()}</Text>
          </View>
        ) : null}
        {props.durationText ? (
          <View
            testID={part("duration")}
            class="shrink-0 flex-row items-center gap-1.5 ps-1.5"
            tooltip={props.timestamp ? rowTooltip(props.timestamp, { testID: part("timestamp-tooltip") }) : undefined}
          >
            {props.modelName || props.agentName ? separator() : null}
            <Text class="whitespace-nowrap tabular-nums">{props.durationText}</Text>
          </View>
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
      <Icon name="more" class="h-3.5 w-3.5" />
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
        {touchActions() ? moreButton() : <View testID={part("actions")} class={cx(ACTION_GROUP_CLASS, props.actionMenuOpen && "pointer-events-auto opacity-100")}>{props.actionButtons}</View>}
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
