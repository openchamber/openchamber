import { host, platform, signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { PromptNavigatorRail } from "../../src/ui/prompt-navigator-rail";
import {
  prependPromptNavigatorHistory,
  promptNavigatorRailParts,
  promptNavigatorRailRows,
  promptNavigatorRailSessionId,
  promptNavigatorRailStates,
  promptNavigatorTurnId,
} from "../../src/ui/prompt-navigator-rail.states";
import type { PromptNavigatorRailFrame } from "../../src/ui/prompt-navigator-rail.states";
import { probe } from "../probe";

function RailFrame({ state, isolated }: { state: PromptNavigatorRailFrame; isolated: boolean }) {
  const turns = signal(state.turns);
  const keyboardOpen = signal(isolated && host.params.keyboard === "true");
  return (
    <>
      <View class="shrink-0" style={{ width: state.width, height: state.height, direction: state.direction }} testID={`${state.id}-frame`}>
        <PromptNavigatorRail
          testID={state.id}
          sessionId={promptNavigatorRailSessionId}
          turnIds={turns().map((turn) => promptNavigatorTurnId(state, turn))}
          previewsByTurnId={promptNavigatorRailParts(state, turns())}
          activeTurnId={state.active ? promptNavigatorTurnId(state, state.active) : null}
          defaultPointerOpen={state.open === "pointer" && host.params.keyboard !== "true"}
          pinned={!isolated}
          isPromptNavigatorPanelOpen={keyboardOpen()}
          setPromptNavigatorPanelOpen={keyboardOpen.set}
          canLoadEarlier={state.history !== undefined}
          isLoadingOlder={state.history === "loading"}
          onSelectTurn={(turnId) => probe(`select:${turnId}`)()}
          onLoadEarlier={() => {
            probe("load-earlier")();
            if (state.turns.length > 20) turns.set(prependPromptNavigatorHistory(turns()));
          }}
        />
      </View>
      {isolated ? (
        <View
          role="button"
          focusable={false}
          testID="rail-shortcut"
          onPress={() => keyboardOpen.set(!keyboardOpen())}
        >
          <Text>{t("chat.promptNavigator.aria")}</Text>
        </View>
      ) : null}
    </>
  );
}

export function PromptNavigatorRailFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = promptNavigatorRailStates.find(({ id }) => id === host.params.railState);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {state ? <RailFrame state={state} isolated /> : promptNavigatorRailRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map((frame) => <RailFrame state={frame} isolated={false} />)}
        </View>
      ))}
    </View>
  );
}
