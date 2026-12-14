import { host, View } from "nsh";

import { bridgeThemes } from "../../src/state/theme-bridge";
import { ComposerDraftTargets } from "../../src/ui/composer-draft-targets";
import { composerDraftFolder, composerDraftTargetsStates } from "../../src/ui/composer-draft-targets.states";
import { probe } from "../probe";

export function ComposerDraftTargetsFixture() {
  const { currentTheme: theme } = bridgeThemes();
  const folderName = host.params.state === "folder-present" ? composerDraftFolder.name : undefined;
  const states = folderName ? composerDraftTargetsStates.filter(({ id }) => id === "vscode-folder-only") : composerDraftTargetsStates;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="flex-row items-center">
            <ComposerDraftTargets {...props} theme={theme} folderTarget={folderName ? { open: true, folderName } : undefined} testID={id} onOpenPicker={(picker) => probe(`${id}:${picker}`)()} />
          </View>
        </View>
      ))}
    </View>
  );
}
