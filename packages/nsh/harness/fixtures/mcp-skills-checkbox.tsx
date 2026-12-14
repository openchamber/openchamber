import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { McpSkillsCheckbox } from "../../src/ui/mcp-skills-checkbox";
import {
  mcpSkillsCheckboxFixtureLocale,
  mcpSkillsCheckboxStates,
  type McpSkillsCheckboxState,
} from "../../src/ui/mcp-skills-checkbox.states";
import { probe } from "../probe";

function CheckboxFrame({ state }: { state: McpSkillsCheckboxState }) {
  const { id, width, direction, failure } = state;
  const enabled = signal(state.enabled);
  const save = async (checked: boolean, onSaved: () => void) => {
    probe(`${id}:save:${checked}`)();
    const previous = enabled();
    enabled.set(checked);
    await Promise.resolve();
    if (failure === "write") {
      enabled.set(previous);
    } else {
      onSaved();
    }
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <McpSkillsCheckbox
        testID={id}
        mcpSkillsSetting={state.enabled === null && failure === undefined ? undefined : { enabled: enabled(), save }}
        onChanged={probe(`${id}:onChanged`)}
      />
    </View>
  );
}

export function McpSkillsCheckboxFixture() {
  const ready = signal(false);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(mcpSkillsCheckboxFixtureLocale).then((loaded) => ready.set(loaded));

  return () => ready() ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      {mcpSkillsCheckboxStates.map((state) => <CheckboxFrame state={state} />)}
    </View>
  ) : null;
}
