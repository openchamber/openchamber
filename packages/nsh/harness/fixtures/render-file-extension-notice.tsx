import { View } from "nsh";

import arabic from "../../src/lib/i18n/catalogs/ar.json";
import { renderFileExtensionNotice } from "../../src/ui/render-file-extension-notice";
import { fileExtensionNoticeStates } from "../../src/ui/render-file-extension-notice.states";
import { probe } from "../probe";

export function FileExtensionNoticeFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {fileExtensionNoticeStates.map(({ id, width, direction, locale, fileKinds }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          {renderFileExtensionNotice({
            fileKinds,
            fileCanvas: { openExcalidrawExtensionCard: probe(id) },
            t: locale === "ar" ? (key) => arabic[key] : undefined,
            testID: id,
          })}
        </View>
      ))}
    </View>
  );
}
