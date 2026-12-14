import { View } from "nsh";

import {
  GeneralConnectionAndPrivacySettings,
  GeneralFilesAndTerminalSettings,
  GeneralInterfaceSettings,
} from "../../src/ui/general-workspace-settings";
import { generalWorkspaceSettingsStates } from "../../src/ui/general-workspace-settings.states";
import { probe } from "../probe";

export function GeneralWorkspaceSettingsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {generalWorkspaceSettingsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id}>
            <GeneralInterfaceSettings testID={`${id}-interface`} isMobile={false} isVSCode={false} isDesktopShell={false} />
            <GeneralFilesAndTerminalSettings
              testID={`${id}-files`}
              isMobile={false}
              isVSCode={false}
              isDesktopShell={false}
              directoryShowHidden={false}
              setDirectoryShowHidden={(show) => probe(`${id}:dotfiles:${show}`)()}
              onFileViewerPreviewChange={(enabled) => probe(`${id}:preview:${enabled}`)()}
            />
            <GeneralConnectionAndPrivacySettings testID={`${id}-connection`} />
          </View>
        </View>
      ))}
    </View>
  );
}
