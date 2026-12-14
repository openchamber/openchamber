import { host, platform, signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { SourceBoardChoicePicker } from "../../src/ui/source-board-choice-picker";
import type { BoardChoice } from "../../src/ui/source-board-choice-picker";
import {
  choicePickerError,
  choicePickerGallery,
  choicePickerID,
  choicePickerRows,
  choicePickerSelection,
  choicePickerStrings,
  sourceBoardChoicePickerStates,
} from "../../src/ui/source-board-choice-picker.states";
import type { FixtureChoice } from "../../src/ui/source-board-choice-picker.states";
import { probe } from "../probe";

type State = typeof sourceBoardChoicePickerStates[number];

function choice(row: FixtureChoice): BoardChoice {
  return { ...row, content: <Text class="min-w-0 shrink truncate">{row.label}</Text> };
}

function PickerCase({ state, initiallyOpen }: { state: State; initiallyOpen: boolean }) {
  const selection = choicePickerSelection(state);
  const selected = signal<readonly string[]>(selection.selected);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width ?? 320, direction: state.direction ?? "ltr" }} class="items-start">
      <SourceBoardChoicePicker
        {...choicePickerStrings(state, t)}
        testID={state.id}
        busy={state.busy === true}
        disabled={state.disabled}
        sheet={state.sheet}
        single={state.single}
        defaultOpen={initiallyOpen}
        selected={selected()}
        selectedChoices={selection.selectedChoices.map(choice)}
        loadChoices={() => {
          probe(`${state.id}:load`)();
          if (state.status === "loading") return new Promise(() => {});
          if (state.status === "error") return Promise.reject(new Error(choicePickerError));
          if (state.concurrentSelection) selected.set(["archived", "build", "external"]);
          return Promise.resolve(choicePickerRows(state).map(choice));
        }}
        onCommit={ids => {
          probe(`${state.id}:commit`)();
          probe(`${state.id}:commit:${ids.join(",")}`)();
          selected.set(ids);
        }}
      />
    </View>
  );
}

export function SourceBoardChoicePickerFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const only = sourceBoardChoicePickerStates.find(state => state.id === host.params.state);
  const ready = sourceBoardChoicePickerStates.find(state => state.id === choicePickerID("ready"));
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-8 bg-background px-4 pb-4 pt-10 text-foreground">
      <View class="items-start gap-2">
        {only
          ? <PickerCase state={only} initiallyOpen={only.open === true} />
          : choicePickerGallery.filter(state => state !== ready).map(state => <PickerCase state={state} initiallyOpen={false} />)}
        <View testID={choicePickerID("outside")} role="button" accessibilityLabel={t("dialog.common.actions.close")} onPress={probe(choicePickerID("outside"))} class={only ? "mt-80 h-6" : "h-6"}>
          <Text class="text-[13.5px] leading-[20px]">{t("dialog.common.actions.close")}</Text>
        </View>
      </View>
      {!only && ready ? <PickerCase state={ready} initiallyOpen /> : null}
    </View>
  );
}
