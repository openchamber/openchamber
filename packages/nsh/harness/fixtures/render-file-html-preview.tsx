import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { renderFileHtmlPreview } from "../../src/ui/render-file-html-preview";
import { RENDER_FILE_HTML_PREVIEW_PATH, renderFileHtmlPreviewStates } from "../../src/ui/render-file-html-preview.states";
import { probe } from "../probe";

export function RenderFileHtmlPreviewFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {renderFileHtmlPreviewStates.map(({ id, width, height, direction, preview }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          {renderFileHtmlPreview({
            testID: id,
            fileAssets: {
              annotateWhenLoadedRef: { current: RENDER_FILE_HTML_PREVIEW_PATH },
              htmlPreview: preview,
              htmlPreviewAnnotation: { isAnnotating: false, toggle: probe(`annotate:${id}`) },
              htmlPreviewFrameRef: () => undefined,
            },
            fileDocument: { fileContent: "" },
            tabs: { selectedFile: { path: RENDER_FILE_HTML_PREVIEW_PATH } },
            runtime: { isVSCode: false },
            t,
          })}
        </View>
      ))}
    </View>
  );
}
