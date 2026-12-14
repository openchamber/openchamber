import { signal, View } from "nsh";

import { probe } from "../probe";
import { Toaster } from "../../src/ui/sonner";
import { SourceBoardProjectPicker, SourceBoardRepositoryPicker, SourceBoardContainerPicker } from "../../src/ui/source-board-pickers";
import { accounts, containers, projects, repositories, sourceBoardPickersStates, type SourceBoardPickerState } from "../../src/ui/source-board-pickers.states";

function Picker({ state }: { state: SourceBoardPickerState }) {
  switch (state.kind) {
    case "project": {
      const project = signal(projects[state.selected]);
      return <SourceBoardProjectPicker
        projects={projects}
        selected={project()}
        ariaLabel={state.direction === "rtl" ? "المشروع" : "Project"}
        onSelect={(id) => {
          const chosen = projects.find((entry) => entry.id === id);
          if (chosen) project.set(chosen);
          probe(`${state.id}:${id}`)();
        }}
        projectName={(entry) => entry.label ?? entry.path}
        size={state.size}
        sheet={state.sheet}
        testID={state.id}
      />;
    }
    case "repository": {
      const selected = signal(state.selected);
      return <SourceBoardRepositoryPicker
        repositories={state.empty ? [] : repositories}
        selected={selected()}
        root="/work"
        allAvailable={state.allAvailable}
        sheet={state.sheet}
        onSelect={(path) => {
          selected.set(path);
          probe(`${state.id}:${path}`)();
        }}
        testID={state.id}
      />;
    }
    case "container": {
      const selected = signal(state.selected);
      const activeAccounts = signal(state.accountState === "accounts" ? accounts : []);
      return <SourceBoardContainerPicker
        provider={state.provider}
        projectMapping={state.mapping}
        multipleAccounts={state.accountState === "accounts"}
        connectedAccounts={activeAccounts()}
        activateAccount={async (provider, id) => {
          probe(`activate:${provider}:${id}`)();
          if (state.result === "pending") await new Promise<never>(() => {});
          if (state.result === "error") throw new Error("The tracker refused the account switch");
          activeAccounts.set(accounts.map((account) => ({ ...account, current: id === account.id })));
        }}
        containers={state.selected === null && !state.result ? [] : containers}
        selectedContainerId={selected()}
        onSelectContainer={(id) => {
          selected.set(id);
          probe(`${state.id}:${id}`)();
        }}
        onAccountSwitched={probe(`switched:${state.provider}`)}
        testID={state.id}
      />;
    }
  }
}

export function SourceBoardProjectPickerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4">
      {sourceBoardPickersStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Picker state={state} />
        </View>
      ))}
      <Toaster />
    </View>
  );
}
