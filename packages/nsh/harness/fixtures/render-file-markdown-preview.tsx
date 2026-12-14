import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { renderFileMarkdownPreview } from "../../src/ui/render-file-markdown-preview";
import { renderFileMarkdownPreviewStates } from "../../src/ui/render-file-markdown-preview.states";
import { probe } from "../probe";

export function RenderFileMarkdownPreviewFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {renderFileMarkdownPreviewStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          {renderFileMarkdownPreview({
            testID: state.id,
            fileComments: { markdownPreviewRef: { current: null } },
            fileDocument: { fileContent: state.content },
            fileEditorExtensions: { previewFontStyle: {} },
            filePreviewRendering: { markdownDocumentAssets: () => undefined, setMainMarkdownScroller: () => undefined },
            markdownPreview: {
              focusMdPreviewContainer: probe(`${state.id}:focus`),
              mdPreviewFindFocusNonce: 0,
              mdPreviewFindOpen: false,
              mdPreviewOutlineOpen: false,
              setMdPreviewFindOpen: () => undefined,
              setMdPreviewOutlineOpen: () => undefined,
            },
            tabs: { selectedFile: state.path ? { path: state.path } : null },
            t,
          })}
        </View>
      ))}
    </View>
  );
}
