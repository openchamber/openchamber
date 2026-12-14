import { signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ThinkingPill } from "../../src/ui/thinking-pill";
import { THINKING_PILL_LOCALE, thinkingPillMobileStates, thinkingPillStates } from "../../src/ui/thinking-pill.states";
import type { ThinkingPillState } from "../../src/ui/thinking-pill.states";
import { probe } from "../probe";

function StateRow({ state }: { state: ThinkingPillState }) {
  const value = signal(state.props.value);
  const changed = probe(`${state.id}:onChange`);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction ?? "ltr" }}>
      <ThinkingPill
        {...state.props}
        testID={state.id}
        value={value()}
        defaultOpen={state.initiallyOpen}
        onChange={(next) => {
          changed();
          probe(`${state.id}:onChange:${next}`)();
          value.set(next);
        }}
      />
    </View>
  );
}

function Matrix({ states }: { states: readonly ThinkingPillState[] }) {
  void showLocale(THINKING_PILL_LOCALE);
  return () => locale() === THINKING_PILL_LOCALE ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-4 pt-4 pb-[150px] text-foreground">
      {states.map((state) => <StateRow state={state} />)}
    </View>
  ) : null;
}

export function ThinkingPillFixture() {
  return <Matrix states={thinkingPillStates} />;
}

export function ThinkingPillMobileFixture() {
  return <Matrix states={thinkingPillMobileStates} />;
}
