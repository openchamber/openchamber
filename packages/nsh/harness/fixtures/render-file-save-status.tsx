import { host, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { renderFileSaveStatus } from "../../src/ui/render-file-save-status";
import { fileSaveStates } from "../../src/ui/render-file-save-status.states";
import { probe } from "../probe";

export function FileSaveStatusFixture() {
  const requested = String(host.params.state ?? "");
  if (requested === "save-uk") void showLocale("uk");
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
      {fileSaveStates.map((state) => (
        <View testID={`${state.id}-frame`} class="min-h-6 items-start" style={{ width: state.width, direction: state.direction }}>
          {() => renderFileSaveStatus({
            ...state, testID: state.id,
            fileSaving: { isDirty: state.dirty, saveDraft: async () => { probe(`${state.id}:draft`)(); return true; } },
            saveButtons: {
              saveCanvas: async () => { probe(`${state.id}:canvas`)(); },
              saveDiagram: async () => { probe(`${state.id}:diagram`)(); },
            },
          }).status}
        </View>
      ))}
    </View>
  );
}
