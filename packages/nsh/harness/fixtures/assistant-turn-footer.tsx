import { host, signal, View } from "nsh";

import { AssistantTurnFooter } from "../../src/ui/assistant-turn-footer";
import { assistantTurnFooterStates, type AssistantTurnFooterState } from "../../src/ui/assistant-turn-footer.states";
import { Button } from "../../src/ui/button";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

function Footer(props: { state: AssistantTurnFooterState }) {
  const open = signal(false);
  const state = props.state;
  return (
    <AssistantTurnFooter
      testID={state.id}
      footerModelName={state.footerModelName}
      footerProviderID={state.footerProviderID}
      footerAgentName={state.footerAgentName}
      footerEffortLabel={state.footerEffortLabel}
      turnDurationText={state.turnDurationText}
      footerTimestamp={state.footerTimestamp}
      alwaysShowMessageActions={state.alwaysShowMessageActions ?? false}
      isTouchContext={state.isTouchContext}
      actionSheetOpen={open()}
      actionMenuOpen={host.params.actionMenuOpen === "true"}
      setActionSheetOpen={(next) => {
        probe(`sheet:${state.id}:${next ? "open" : "closed"}`)();
        open.set(next);
      }}
      actionButtons={
        <>
          <Button testID={`${state.id}-action-copy`} variant="ghost" size="icon" class="size-[26px]" accessibilityLabel="Copy" onPress={probe(`action:${state.id}:copy`)}>
            <Icon name="check" class="size-[13px]" />
          </Button>
          <Button testID={`${state.id}-action-retry`} variant="ghost" size="icon" class="size-[26px]" accessibilityLabel="Retry" onPress={probe(`action:${state.id}:retry`)}>
            <Icon name="refresh" class="size-[13px]" />
          </Button>
        </>
      }
      isMiniChatSurface={state.isMiniChatSurface ?? false}
      isLastAssistantInTurn={state.isLastAssistantInTurn}
      hasStopFinish={state.hasStopFinish}
      turnGroupingContext={state.turnGroupingContext}
      onOpenTurnDiff={({ file, turnId }) => probe(`diff:${file}:${turnId ?? "latest"}`)()}
      footerSheetActions={[
        { id: "copy", label: "Copy message", icon: <Icon name="check" class="size-4" />, onSelect: probe(`select:${state.id}:copy`) },
        { id: "fork", label: "Fork from here", icon: <Icon name="refresh" class="size-4" />, disabled: true, onSelect: probe(`select:${state.id}:fork`) },
      ]}
    />
  );
}

export function AssistantTurnFooterFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {assistantTurnFooterStates.map((state) => (
        <View testID={`${state.id}-frame`} class="group/message" style={{ width: state.width, direction: state.direction }}>
          <Footer state={state} />
        </View>
      ))}
    </View>
  );
}
