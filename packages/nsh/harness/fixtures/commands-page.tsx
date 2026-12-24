import { host, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import type { Command, CommandConfig } from "@/stores/useCommandsStore";

import { CommandsPage } from "../../src/ui/commands-page";
import type { CommandDraft, CommandsStoreView } from "../../src/ui/commands-page";
import { COMMANDS_PAGE_SCENARIO_BUTTONS, commandsPageFixtureLateCommand, commandsPageScenarios, commandsPageStates, createCommandsPageFixtureWrites } from "../../src/ui/commands-page.states";
import type { CommandsPageScenario } from "../../src/ui/commands-page.states";
import { probe } from "../probe";

function fixtureStore() {
  const selectedCommandName = signal<string | null>(commandsPageScenarios.edit.selectedCommandName);
  const commands = signal<Command[]>(commandsPageScenarios.edit.commands);
  const commandDraft = signal<CommandDraft | null>(commandsPageScenarios.edit.commandDraft);
  const publish = (name: string, config: Partial<CommandConfig>) =>
    commands.update((entries) => entries.map((command) => command.name === name ? { ...command, ...config } : command));
  const writes = createCommandsPageFixtureWrites(publish);
  const deferSave = host.params.write === "slow";
  const deferCatalog = host.params.create === "late";
  let created: CommandConfig | null = null;
  const view: CommandsStoreView = {
    get selectedCommandName() {
      return selectedCommandName();
    },
    get commands() {
      return commands();
    },
    get commandDraft() {
      return commandDraft();
    },
    getCommandByName: (name) => commands().find((command) => command.name === name),
    createCommand: async (config: CommandConfig) => {
      probe(`createCommand:${config.name}`)();
      probe(`create:${config.name}:${config.scope}:${config.template}`)();
      if (deferCatalog) created = config;
      else commands.update((entries) => [...entries, config]);
      return true;
    },
    updateCommand: async (name: string, config: Partial<CommandConfig>) => {
      probe(`updateCommand:${name}`)();
      probe(`write:${name}:${config.subagent}:${config.description ?? ""}:${config.template ?? ""}`)();
      if (deferSave) return writes.hold(name, config);
      if (created?.name === name) created = { ...created, ...config };
      publish(name, config);
      return true;
    },
    setCommandDraft: (draft) => commandDraft.set(draft),
    setSelectedCommand: (name) => selectedCommandName.set(name),
  };
  const show = (scenario: CommandsPageScenario) => {
    const next = commandsPageScenarios[scenario];
    commands.set(next.commands);
    commandDraft.set(next.commandDraft);
    selectedCommandName.set(next.selectedCommandName);
  };
  const load = () => {
    const entry = created ?? commandsPageFixtureLateCommand;
    commands.update((entries) => [...entries.filter(({ name }) => name !== entry.name), entry]);
  };
  return { view, show, writes, load };
}

export function CommandsPageFixture() {
  const store = fixtureStore();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row gap-2">
        {COMMANDS_PAGE_SCENARIO_BUTTONS.map((scenario) => (
          <View
            testID={`commands-page-show-${scenario}`}
            role="button"
            class="h-6 justify-center rounded bg-muted px-2 text-[12.5px] leading-[18px]"
            onPress={() => store.show(scenario)}
          >
            <Text>{scenario}</Text>
          </View>
        ))}
      </View>
      <View class="flex-row gap-2">
        <View testID="commands-page-load" role="button" onPress={store.load}><Text>Load catalog</Text></View>
        <View testID="commands-page-publish" role="button" onPress={store.writes.publish}><Text>Publish save</Text></View>
        <View testID="commands-page-finish" role="button" onPress={() => store.writes.finish(true)}><Text>Finish save</Text></View>
        <View testID="commands-page-fail" role="button" onPress={() => store.writes.finish(false)}><Text>Fail save</Text></View>
      </View>
      {host.params.controls ? (
        <Input testID="commands-page-focus-legacy" accessibilityLabel="focus-legacy" value="" onFocus={() => store.show("legacy")} />
      ) : null}
      {commandsPageStates.map(({ id, width, height, direction }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <CommandsPage testID={id} commandsStore={store.view} settingsDirectory={null} hasSettingsCheckout={false} />
        </View>
      ))}
    </View>
  );
}
