import * as React from "react";

import { CommandsPage } from "@/components/sections/commands/CommandsPage";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";
import { useCommandsStore, type Command, type CommandConfig } from "@/stores/useCommandsStore";

import { COMMANDS_PAGE_SCENARIO_BUTTONS, commandsPageFixtureLateCommand, commandsPageScenarios, commandsPageStates, createCommandsPageFixtureWrites } from "../../../src/ui/commands-page.states";
import type { CommandsPageScenario } from "../../../src/ui/commands-page.states";
import { Tagger } from "./tag";

const show = (scenario: CommandsPageScenario) => {
  const next = commandsPageScenarios[scenario];
  useCommandsStore.setState({
    selectedCommandName: next.selectedCommandName,
    commands: next.commands,
    commandsByDirectory: { __default__: next.commands },
    commandDraft: next.commandDraft,
  });
};

const replaceCatalog = (commands: Command[]) => {
  useCommandsStore.setState({ commands, commandsByDirectory: { __default__: commands } });
};

function fixtureStore() {
  const catalog = () => useCommandsStore.getState().commands;
  const publish = (name: string, config: Partial<CommandConfig>) =>
    replaceCatalog(catalog().map((command) => command.name === name ? { ...command, ...config } : command));
  const writes = createCommandsPageFixtureWrites(publish);
  const params = new URLSearchParams(location.search);
  let created: CommandConfig | null = null;
  return {
    setup() {
      const previous = useCommandsStore.getState();
      useConfigStore.setState({ loadProviders: async () => undefined, loadAgents: async () => true });
      useCommandsStore.setState({
        createCommand: async (config) => {
          if (params.get("create") === "late") created = config;
          else replaceCatalog([...catalog(), config]);
          return true;
        },
        updateCommand: async (name, config) => {
          if (params.get("write") === "slow") return writes.hold(name, config);
          if (created?.name === name) created = { ...created, ...config };
          publish(name, config);
          return true;
        },
      });
      show("edit");
      return () => useCommandsStore.setState(previous);
    },
    load() {
      const entry = created ?? commandsPageFixtureLateCommand;
      replaceCatalog([...catalog().filter(({ name }) => name !== entry.name), entry]);
    },
    writes,
  };
}

const tagPages = (root: HTMLElement) => {
  for (const state of commandsPageStates) {
    const page = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!page) continue;
    page.setAttribute("data-testid", state.id);
    const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${state.id}-${part}`);
    const tagField = (field: Element | null, part: string) => {
      tag(field, `${part}-field`);
      tag(field?.closest(".oc-field"), part);
    };
    tagField(page.querySelector('textarea[rows="2"]'), "description");
    tagField(page.querySelector('textarea[rows="12"]'), "template");
    tag(page.querySelector('[role="switch"]'), "subagent");
    tag(page.querySelector("p.mt-2.typography-meta"), "template-hint");
    const inputs = [...page.querySelectorAll("input:not([type=checkbox])")];
    tag(inputs.find((input) => input.closest('[data-settings-item="commands.name"]')), "name");
    tag(inputs.find((input) => input.closest('[data-settings-item="commands.variant"]')), "variant");
    tag(page.querySelector('[data-settings-item="commands.name"] button[role="combobox"]'), "scope");
    for (const button of page.querySelectorAll("button")) {
      const text = button.textContent?.trim();
      if (text === "Create" || text === "Saving...") tag(button, "create");
      if (text === "Cancel") tag(button, "cancel");
    }
  }
};

export function CommandsPageFixture() {
  const [store] = React.useState(fixtureStore);
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const dispose = store.setup();
    setReady(true);
    return dispose;
  }, [store]);
  if (!ready) return null;
  return (
    <ThemeSystemProvider>
      <I18nProvider>
        <SettingsDirectoryContext.Provider value={null}>
          <Tagger apply={tagPages} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            <div style={{ display: "flex", flexDirection: "row", gap: 8 }}>
              {COMMANDS_PAGE_SCENARIO_BUTTONS.map((scenario) => (
                <button
                  key={scenario}
                  type="button"
                  data-testid={`commands-page-show-${scenario}`}
                  className="flex h-6 items-center rounded bg-muted px-2 text-[12.5px] leading-[18px]"
                  onClick={() => show(scenario)}
                >
                  {scenario}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" data-testid="commands-page-load" onClick={store.load}>Load catalog</button>
              <button type="button" data-testid="commands-page-publish" onClick={store.writes.publish}>Publish save</button>
              <button type="button" data-testid="commands-page-finish" onClick={() => store.writes.finish(true)}>Finish save</button>
              <button type="button" data-testid="commands-page-fail" onClick={() => store.writes.finish(false)}>Fail save</button>
            </div>
            {commandsPageStates.map(({ id, width, height, direction }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
                <CommandsPage />
              </div>
            ))}
          </div>
        </SettingsDirectoryContext.Provider>
      </I18nProvider>
    </ThemeSystemProvider>
  );
}
