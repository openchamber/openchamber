import { host, platform, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../src/lib/i18n";
import { OpenChamberToolsSettings } from "../../src/ui/open-chamber-tools-settings";
import {
  openChamberToolsSettingsStates,
  TOOLS_SETTINGS_IMAGE_MODELS,
  TOOLS_SETTINGS_ORGANIZATION,
  TOOLS_SETTINGS_UI_STATE,
  TOOLS_SETTINGS_WORKFLOW_POLICY,
} from "../../src/ui/open-chamber-tools-settings.states";
import { probe } from "../probe";

export function OpenChamberToolsSettingsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  useUIStore.setState(TOOLS_SETTINGS_UI_STATE);
  opencodeClient.listImageModels = async () => TOOLS_SETTINGS_IMAGE_MODELS;
  const managedByText = t("settings.enterprise.managedBy", { organization: TOOLS_SETTINGS_ORGANIZATION });

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {openChamberToolsSettingsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <OpenChamberToolsSettings
            testID={id}
            workflowPolicy={TOOLS_SETTINGS_WORKFLOW_POLICY}
            managedByText={managedByText}
            loadGuestCatalog={probe(`${id}:loadGuestCatalog`)}
            refreshAgentMemory={probe(`${id}:refreshAgentMemory`)}
          />
        </View>
      ))}
    </View>
  );
}
