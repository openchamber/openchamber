import { signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { ClassifierTestButton } from "../../src/ui/classifier-test-button";
import {
  classifierTestButtonColumns,
  classifierTestButtonDirectory,
  classifierTestButtonGap,
  classifierTestButtonLocale,
  classifierTestButtonWidth,
  type ClassifierTestButtonState,
} from "../../src/ui/classifier-test-button.states";
import { probe } from "../probe";

function Scenario(state: ClassifierTestButtonState) {
  const { id, width, direction, outcome, started, disabled, savedCustom, draft } = state;
  return (
    <View testID={`${id}-frame`} style={{ width: width ?? classifierTestButtonWidth, direction }}>
      <ClassifierTestButton
        testID={id}
        direction={direction}
        disabled={disabled}
        savedCustom={savedCustom}
        draft={draft === undefined ? undefined : () => {
          probe(`${id}:draft`)();
          return draft;
        }}
        directory={classifierTestButtonDirectory(id)}
        initialTestState={started ? outcome : undefined}
        classifierSourceNames={{
          custom: t("settings.classification.source.custom.name"),
          gemini: t("settings.classification.source.gemini.name"),
          openrouter: t("settings.classification.source.openrouter.name"),
          vercel: t("settings.classification.source.vercel.name"),
        }}
        testClassifier={async (custom, directory, saved, signal) => {
          probe(`${id}:test`)();
          probe(`${id}:args:${JSON.stringify({ custom, directory, saved })}`)();
          if (outcome.kind === "failed") throw new Error(outcome.error);
          if (outcome.kind === "running") {
            return new Promise((_resolve, reject) => {
              signal.addEventListener("abort", () => reject(signal.reason), { once: true });
            });
          }
          return outcome.result;
        }}
      />
    </View>
  );
}

export function ClassifierTestButtonFixture() {
  const localized = signal(false);
  void showLocale(classifierTestButtonLocale).then(localized.set);
  return (
    <View testID="fixture" class="self-start flex-row items-start bg-background p-4 text-foreground antialiased" style={{ gap: classifierTestButtonGap, direction: "ltr" }}>
      {localized() && classifierTestButtonColumns.map((column) => (
        <View class="items-start" style={{ gap: classifierTestButtonGap }}>
          {column.map((state) => <Scenario {...state} />)}
        </View>
      ))}
    </View>
  );
}
