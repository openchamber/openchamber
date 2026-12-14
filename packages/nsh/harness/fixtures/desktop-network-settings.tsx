import { host, platform, View, signal } from "nsh";

import { initializeRuntimeEndpoint } from "@/lib/runtime-switch";

import { DesktopNetworkSettings, type DesktopRestartPatch } from "../../src/ui/desktop-network-settings";
import {
  DESKTOP_API_BASE_URL,
  DESKTOP_LAN_ADDRESS,
  desktopNetworkSettingsStates,
  networkSettingsForCase,
} from "../../src/ui/desktop-network-settings.states";
import { probe } from "../probe";

const describePatch = (patch: DesktopRestartPatch | null) => {
  if (!patch) return "none";
  const parts = [];
  if (patch.desktopLanAccessEnabled !== undefined) parts.push(`lan=${patch.desktopLanAccessEnabled}`);
  if (patch.desktopUiPassword !== undefined) {
    parts.push(patch.desktopUiPassword === "" ? "password=removed" : `passwordMatchesFixture=${patch.desktopUiPassword === "fixture-password"}`);
  }
  return parts.join(",");
};

export function DesktopNetworkSettingsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  initializeRuntimeEndpoint({ apiBaseUrl: DESKTOP_API_BASE_URL });
  const networkDraft = signal<DesktopRestartPatch | null>(null);
  const settings = networkSettingsForCase(String(host.params.case ?? ""));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {desktopNetworkSettingsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <DesktopNetworkSettings
            testID={id}
            isLocalDesktop
            loadDesktopSettings={async () => settings}
            getDesktopLanAddress={async () => DESKTOP_LAN_ADDRESS}
            restartDesktopApp={async () => {
              probe(`${id}:restart`)();
              return true;
            }}
            setRestartDraft={(_owner, patch) => networkDraft.set(patch)}
            hasPendingRestart={networkDraft() !== null}
            saveDesktopRestartDrafts={async () => {
              probe(`${id}:save:${describePatch(networkDraft())}`)();
              return networkDraft() !== null;
            }}
          />
        </View>
      ))}
    </View>
  );
}
