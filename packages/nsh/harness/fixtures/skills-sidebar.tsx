import { effect, host, keymap, signal, View } from "nsh";

import { SkillsSidebar } from "../../src/ui/skills-sidebar";
import { SettingsAvailabilityProvider } from "../../src/ui/settings-section";
import { SETTINGS_WEB_CONTEXT } from "../../src/ui/settings-section.states";
import { skillsSidebarStates } from "../../src/ui/skills-sidebar.states";
import { probe } from "../probe";

function Frame({ state }: { state: (typeof skillsSidebarStates)[number] }) {
  const { id, directory, options } = state;
  const skills = signal(state.skills);
  const selectedSkillName = signal<string | null>("new-skill");
  const { changes } = host.params;
  effect(() => {
    if (id !== "skills-sidebar-default" || !changes) return undefined;
    return keymap.bind("f8", () => {
      const others = skills().filter((skill) => skill.name !== "docs");
      const docs = skills().find((skill) => skill.name === "docs");
      if (changes === "reread") skills.set(skills().map((skill) => ({ ...skill })));
      else skills.set(changes === "replaced" && docs ? [...others, { ...docs, scope: "user", path: "/skills/docs/SKILL.md" }] : others);
    }, { when: "always" });
  });
  return (
    <View testID={`${id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }} class="flex-col">
      <SkillsSidebar testID={id} skills={skills()} selectedSkillName={selectedSkillName()} settingsDirectory={directory}
        mcpSkillsSetting={{ enabled: false, save: async (enabled) => probe(`${id}:mcp-skills:${enabled}`)() }}
        isMobile={options.touch} hasFinePointer={!options.touch}
        skillOffReason={(skill) => skill.id === "switched-off" ? "switch" : skill.id === "blocked" ? "policy" : null}
        loadSkills={async (path) => { probe(`${id}:load:${path}`)(); return true; }}
        setSkillDraft={(draft) => probe(`${id}:draft:${JSON.stringify(draft)}`)()}
        setSelectedSkill={(name) => { selectedSkillName.set(name); probe(`${id}:select:${name}`)(); }}
        onItemSelect={probe(`${id}:item-select`)}
        deleteSkill={async (name, path, location) => {
          probe(`${id}:delete:${name}:${path}`)();
          probe(`${id}:delete-at:${JSON.stringify(location)}`)();
          if (options.delete === "pending") return new Promise(() => undefined);
          if (options.delete === "fail") return false;
          skills.set(skills().filter((skill) => skill.name !== name));
          return true;
        }}
        renameSkill={async (name, next, path) => {
          probe(`${id}:rename:${name}:${next}:${path}`)();
          if (options.rename === "fail") return false;
          skills.set(skills().map((skill) => skill.name === name ? { ...skill, name: next } : skill));
          return true;
        }}
        getSkillDetail={async (name, path) => {
          probe(`${id}:detail:${name}:${path}`)();
          return options.duplicate === "fail" ? null : {
            name, sources: { md: { exists: true, path: `/skills/${name}/SKILL.md`, dir: `/skills/${name}`, fields: ["description"], supportingFiles: [] } },
          };
        }} />
    </View>
  );
}

export function SkillsSidebarFixture() {
  return (
    <SettingsAvailabilityProvider value={SETTINGS_WEB_CONTEXT} isSettingsAnchorAvailable={() => host.params.mcpSkills === "true"}>
      <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
        {skillsSidebarStates.map((state) => <Frame state={state} />)}
      </View>
    </SettingsAvailabilityProvider>
  );
}
