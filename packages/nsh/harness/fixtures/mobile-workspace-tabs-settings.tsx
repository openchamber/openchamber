import { batch, host, platform, signal, View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";
import { pluginIdFromMode } from "@/lib/surfaces/modes";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MobileWorkspaceTabsSettings } from "../../src/ui/mobile-workspace-tabs-settings";
import {
  initialWorkspaceTabPreset,
  workspaceTabFrames,
  workspaceTabPresets,
  type WorkspaceTabPreset,
} from "../../src/ui/mobile-workspace-tabs-settings.states";
import { probe } from "../probe";

function seed(preset: WorkspaceTabPreset) {
  useGuestsStore.setState({
    guests: preset.extensions.map(({ mode, name }) => {
      const guest = { id: pluginIdFromMode(mode), name: name ?? "", icon: "", capabilities: { requested: [], granted: [] } };
      if (name === undefined) Reflect.deleteProperty(guest, "name");
      return guest;
    }),
  });
  useUIStore.setState({ mobileWorkspaceTabOrder: preset.order, mobileWorkspaceHiddenTabs: preset.hidden });
}

export function MobileWorkspaceTabsSettingsFixture() {
  const preset = signal(initialWorkspaceTabPreset);
  const { setMobileWorkspaceTabOrder, setMobileWorkspaceTabVisible } = useUIStore.getState();
  useUIStore.setState({
    setMobileWorkspaceTabOrder: (ids) => {
      probe(`order:${ids.join(",")}`)();
      setMobileWorkspaceTabOrder(ids);
    },
    setMobileWorkspaceTabVisible: (id, visible, extensions) => {
      probe(`visible:${id}:${visible}:${extensions?.join(",") ?? ""}`)();
      setMobileWorkspaceTabVisible(id, visible, extensions);
    },
  });
  seed(preset());
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  const activate = async (next: WorkspaceTabPreset) => {
    if (!(await showLocale(next.locale))) return;
    batch(() => {
      seed(next);
      preset.set(next);
    });
  };

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      <View class="flex-row items-start gap-3">
        {workspaceTabFrames(preset()).map(({ id, width, direction }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <MobileWorkspaceTabsSettings testID={id} extensions={preset().extensions.map(({ mode }) => mode)} />
          </View>
        ))}
      </View>
      <View class="flex-row gap-3">
        {workspaceTabPresets.map((next, index) => (
          <Button
            testID={`${next.id}-show`}
            variant="ghost"
            size="sm"
            label={["Defaults", "All tabs hidden", "Arabic"][index]}
            onPress={() => void activate(next)}
          />
        ))}
      </View>
    </View>
  );
}
