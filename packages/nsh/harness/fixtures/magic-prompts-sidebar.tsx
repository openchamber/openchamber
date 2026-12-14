import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MagicPromptsSidebar } from "../../src/ui/magic-prompts-sidebar";
import { defaultMagicPromptId } from "../../src/ui/magic-prompts-sidebar-items";
import {
  magicPromptsSidebarLocale,
  magicPromptsSidebarStates,
  unmatchedPromptSelection,
} from "../../src/ui/magic-prompts-sidebar.states";
import { probe } from "../probe";

export function MagicPromptsSidebarFixture() {
  const initial = host.params.state === unmatchedPromptSelection.id
    ? unmatchedPromptSelection.props.selectedPromptId
    : undefined;
  const selectedPromptId = signal<string | undefined>(initial);
  const ready = signal(false);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(magicPromptsSidebarLocale).then((loaded) => ready.set(loaded));

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {ready() && magicPromptsSidebarStates.map(({ id, width, height, direction, onItemSelect }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <MagicPromptsSidebar
            testID={id}
            selectedPromptId={selectedPromptId()}
            setSelectedPromptId={(promptId) => {
              probe(`${id}:setSelectedPromptId:${promptId}`)();
              selectedPromptId.set(promptId);
            }}
            onItemSelect={onItemSelect
              ? () => probe(`${id}:onItemSelect:${selectedPromptId() ?? defaultMagicPromptId}`)()
              : undefined}
          />
        </View>
      ))}
    </View>
  );
}
