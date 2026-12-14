import { signal, View } from "nsh";

import { CommitActionsDropdown, CommitListPanel } from "../../src/ui/commit-list-panel";
import { commitActions, dropdownStates, headCommit, panelHeight, panelRows } from "../../src/ui/commit-list-panel.states";
import { probe } from "../probe";

function record(id: string) {
  return (action: string, entry: typeof headCommit) => {
    probe(`${id}:${entry.hash}:${action}`)();
    return undefined;
  };
}

function PanelFrame({ state }: { state: (typeof panelRows)[number][number] }) {
  const { id, width, direction, props } = state;
  const selected = signal(props.selectedHash);
  const focusSelected = signal(props.focusSelected ?? false);
  const actions = { ...commitActions("full", record(id)), dialogs: <></> };
  return (
    <View testID={`${id}-frame`} style={{ width, height: panelHeight, direction: direction ?? "ltr" }}>
      <CommitListPanel
        {...props}
        testID={id}
        selectedHash={selected()}
        focusSelected={focusSelected()}
        actions={actions}
        timeFormatPreference="24h"
        onSelectCommit={(entry) => {
          probe(`${id}:select:${entry.hash}`)();
          selected.set(entry.hash);
        }}
        onRefresh={probe(`${id}:retry`)}
        onLoadMore={probe(`${id}:more`)}
        onFocused={() => {
          probe(`${id}:focused`)();
          focusSelected.set(false);
        }}
      />
    </View>
  );
}

export function CommitActionsDropdownFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {panelRows.map((row) => (
        <View class="flex-row gap-3">
          {row.map((state) => <PanelFrame state={state} />)}
        </View>
      ))}
      <View class="flex-row gap-3">
        {dropdownStates.map(({ id, actions }) => (
          <View testID={`${id}-frame`} class="w-60 flex-row justify-end">
            <CommitActionsDropdown
              testID={id}
              entry={headCommit}
              actions={{ ...commitActions(actions, record(id)), dialogs: <></> }}
            />
          </View>
        ))}
      </View>
    </View>
  );
}
