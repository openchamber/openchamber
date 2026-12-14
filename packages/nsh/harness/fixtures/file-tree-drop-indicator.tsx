import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import dictionary from "../../src/lib/i18n/catalogs/uk.json";
import { FileTreeDropIndicator } from "../../src/ui/file-tree-drop-indicator";
import { fileTreeDropIndicatorFixtureLocale, fileTreeDropIndicatorStates } from "../../src/ui/file-tree-drop-indicator.states";
import { probe } from "../probe";

export function FileTreeDropIndicatorFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({ [fileTreeDropIndicatorFixtureLocale]: dictionary });
  setLocale(fileTreeDropIndicatorFixtureLocale);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {fileTreeDropIndicatorStates.map(({ id, width, height, direction, props }) => (
        <View testID={`${id}-frame`} class="relative" style={{ width, height, direction }}>
          <FileTreeDropIndicator testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
