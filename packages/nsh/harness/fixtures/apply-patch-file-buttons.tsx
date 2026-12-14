import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { ApplyPatchFileButtons } from "../../src/ui/apply-patch-file-buttons";
import { APPLY_PATCH_DIRECTORY, APPLY_PATCH_OPEN_DIFF_LABEL_KEY, applyPatchFileButtonsStates } from "../../src/ui/apply-patch-file-buttons.states";
import { probe } from "../probe";

export function ApplyPatchFileButtonsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {applyPatchFileButtonsStates.map((state) => (
        <View
          testID={`${state.id}-frame`}
          class="flex-row flex-wrap items-center gap-1 text-[13.5px] leading-[20px]"
          style={{ width: state.width, direction: state.direction }}
        >
          <ApplyPatchFileButtons
            testID={state.id}
            animate={state.animate}
            currentDirectory={APPLY_PATCH_DIRECTORY}
            metadata={{ files: state.files }}
            fileEntries={state.entries}
            openDiffLabel={t(APPLY_PATCH_OPEN_DIFF_LABEL_KEY)}
            showFileIcons={state.showFileIcons}
            textClass={state.textClass}
            onFileClick={state.openable ? (file) => probe(`${state.id}-open:${state.files.indexOf(file)}`)() : undefined}
          />
        </View>
      ))}
    </View>
  );
}
