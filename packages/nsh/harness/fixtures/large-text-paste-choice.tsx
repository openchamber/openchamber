import { host, platform, signal, View } from "nsh";
import type { ViewRef } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { LargeTextPasteChoice } from "../../src/ui/large-text-paste-choice";
import { largeTextPasteChoiceLocale, largeTextPasteChoiceStates } from "../../src/ui/large-text-paste-choice.states";
import type { LargeTextPasteChoiceState } from "../../src/ui/large-text-paste-choice.states";
import { probe } from "../probe";

function ChoiceState({ id, width, direction, props }: LargeTextPasteChoiceState) {
  const result = signal("");
  const finish = (outcome: string) => {
    probe(`${id}-result-${outcome}`)();
    result.set(outcome);
  };
  return (
    <View class="relative h-16" style={{ width, direction }}>
      <View testID={`${id}-frame`} class={`absolute start-0 end-0 h-4 ${props.expanded ? "top-0" : "top-12"}`}>
        {result() ? (
          <View testID={`${id}-result-${result()}`} class="absolute start-0 top-0 size-1" />
        ) : (
          <LargeTextPasteChoice
            testID={id}
            {...props}
            onChoose={(action, explicit) => finish(explicit ? action : "blur")}
            onTypeThrough={(text) => finish(`typed-${text === " " ? "space" : text}`)}
          />
        )}
      </View>
    </View>
  );
}

export function LargeTextPasteChoiceFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(largeTextPasteChoiceLocale);
  let outside: ViewRef | undefined;
  return () => locale() === largeTextPasteChoiceLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {largeTextPasteChoiceStates.map((state) => <ChoiceState {...state} />)}
      <View
        testID="large-text-paste-choice-outside"
        ref={(node) => { outside = node; }}
        role="button"
        accessibilityLabel={t("chat.chatInput.placeholder.chatCompact")}
        class="h-6 w-24 rounded bg-muted focus:bg-interactive-selection"
        onPress={() => outside?.focus()}
      />
    </View>
  ) : null;
}
