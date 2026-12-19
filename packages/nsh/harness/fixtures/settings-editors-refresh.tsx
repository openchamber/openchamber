import { keymap, signal, Text, View } from "nsh";

import { CommandsPage } from "../../src/ui/commands-page";
import type { CommandsStoreView } from "../../src/ui/commands-page";
import { SkillsPage } from "../../src/ui/skills-page";

const commandDraft = { name: "new-command", scope: "user" as const, template: "" };
const skillDraft = { name: "new-skill", scope: "user" as const, source: "opencode" as const, description: "" };

export function SettingsEditorsRefreshFixture() {
  const revision = signal(0);
  keymap.bind("f9", () => revision.update((value) => value + 1), { when: "always", overFocused: true });
  const commandsStore = (): CommandsStoreView => {
    const commands = Array.from({ length: revision() }, (_, index) => ({ name: `other-${index}`, template: "Other" }));
    return {
      selectedCommandName: commandDraft.name,
      commands,
      commandDraft,
      getCommandByName: (name) => commands.find((command) => command.name === name),
      createCommand: async () => true,
      updateCommand: async () => true,
      setCommandDraft: () => {},
      setSelectedCommand: () => {},
    };
  };
  const skillsStore = () => ({ revision: revision(), skills: [], selected: skillDraft.name, draft: skillDraft });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <Text testID="revision">{`Read ${revision()}`}</Text>
      <View style={{ width: 640, height: 340 }}>
        <CommandsPage testID="commands" commandsStore={commandsStore()} settingsDirectory={null} hasSettingsCheckout={false} />
      </View>
      <View style={{ width: 640, height: 340 }}>
        <SkillsPage
          testID="skills"
          view="installed"
          settingsDirectory={null}
          hasSettingsCheckout={false}
          skills={skillsStore().skills}
          skillsLoaded
          selectedSkillName={skillsStore().selected}
          skillDraft={skillsStore().draft}
          setSelectedSkill={() => {}}
          setSkillDraft={() => {}}
        />
      </View>
    </View>
  );
}
