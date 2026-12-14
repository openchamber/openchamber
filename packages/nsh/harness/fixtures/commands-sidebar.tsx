import { host, platform, signal, View } from "nsh";

import type { Command, CommandConfig } from "@/stores/useCommandsStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { CommandsSidebar } from "../../src/ui/commands-sidebar";
import { COMMANDS_UNIT, commandsState, OTHER_PROJECT, PROJECT, SKILL_NAMES } from "../../src/ui/commands-sidebar.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function CommandsSidebarFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = commandsState(String(host.params.unit ?? ""));
  useUIStore.setState({ isMobile: state.mobile === true });
  const selected = signal<string | null>(state.selected ?? null);
  const directory = signal<string | null>(state.noProject ? null : PROJECT.path);
  const commands = signal<Command[]>(state.commands);
  const release = signal<(() => void) | null>(null);
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const load = (kind: string, path?: string | null) => {
    probe(`load:${kind}:${path}`)();
    return Promise.resolve(true);
  };
  return () => ready() ? (
    <View testID="fixture" class="bg-background" style={{ width: state.width ?? 300, height: 440, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      {state.hold ? <Button testID="commands-release" label="Finish write" disabled={!release()} onPress={() => { release()?.(); release.set(null); }} /> : null}
      <CommandsSidebar
        testID={COMMANDS_UNIT}
        commands={commands()}
        skills={SKILL_NAMES}
        settingsDirectory={directory()}
        selectedCommandName={selected()}
        setSelectedCommand={(name: string | null) => { selected.set(name); probe(`selected:${name}`)(); }}
        setCommandDraft={(draft) => probe(`draft:${JSON.stringify(draft)}`)()}
        loadCommands={(path) => load("commands", path)}
        loadSkills={(path) => load("skills", path)}
        isBuiltIn={(command) => command.name === "init" || command.name === "review"}
        isMobile={state.mobile}
        projectSelectorProps={state.noProject ? undefined : {
          target: { machine: null, directory: directory(), directories: [PROJECT.path, OTHER_PROJECT.path] },
          projectChoices: [PROJECT, OTHER_PROJECT],
          onSelectTarget: (_area: string, _machine: string | null, path: string | null) => directory.set(path),
        }}
        renameSuccessMessage={(name) => `Command renamed to "${name}"`}
        createCommand={async (draft: CommandConfig, path) => {
          probe(`create:${path}:${JSON.stringify(draft)}`)();
          if (state.fail === "create") return false;
          commands.set([...commands(), draft]);
          return true;
        }}
        deleteCommand={async (name, path) => {
          probe(`delete:${path}:${name}`)();
          if (state.hold) await new Promise<void>((resolve) => release.set(() => resolve));
          if (state.fail === "delete") return false;
          if (name !== "init" && name !== "review") commands.set(commands().filter((entry) => entry.name !== name));
          return true;
        }}
        onItemSelect={probe("onItemSelect")}
      />
      <Toaster />
    </View>
  ) : null;
}
