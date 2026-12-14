import { View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import ukrainian from "../../src/lib/i18n/catalogs/uk.json";
import { FolderGonePane } from "../../src/ui/folder-gone-pane";
import { folderGonePaneFrameHeight, folderGonePaneRows } from "../../src/ui/folder-gone-pane.states";

export function FolderGonePaneFixture() {
  addTranslations({ uk: ukrainian });
  setLocale("uk");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {folderGonePaneRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map(({ id, width, direction, props }) => (
            <View testID={`${id}-frame`} style={{ width, height: folderGonePaneFrameHeight, direction }}>
              <FolderGonePane testID={id} {...props} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
