import { View } from "nsh";

import { ThemeImportButton } from "../../src/ui/theme-import-button";
import { themeImportButtonStates } from "../../src/ui/theme-import-button.states";
import { probe } from "../probe";

export function ThemeImportButtonFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {themeImportButtonStates.map((state) => (
        <View testID={`${state.id}-frame`} class="@container" style={{ width: state.width, direction: state.direction }}>
          <ThemeImportButton
            testID={state.id}
            installer={{
              busy: state.installerBusy,
              install: async () => {
                probe(`${state.id}:install`)();
                return true;
              },
            }}
            importThemeFile={async (file) => {
              probe(`${state.id}:import:${file.name}`)();
              return { ok: true, name: "Imported" };
            }}
          />
        </View>
      ))}
    </View>
  );
}
