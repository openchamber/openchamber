import { host, platform, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { renderFileSourceEditor, type RenderFileSourceEditorArgs } from "../../src/ui/render-file-source-editor";
import { renderFileSourceEditorStates, type RenderFileSourceEditorFixtureState } from "../../src/ui/render-file-source-editor.states";
import { probe } from "../probe";

function Editor(props: { state: RenderFileSourceEditorFixtureState }) {
  const state = props.state;
  const draft = signal(state.content);
  const searchOpen = signal(false);
  const symbolsOpen = signal(false);
  const args = (): RenderFileSourceEditorArgs => ({
    draft: { draftContent: draft() },
    fileSaving: { editDraft: (value: string) => { draft.set(value); probe(`${state.id}:editDraft`)(); } },
    editor: {
      editorViewRef: { current: null },
      editorWrapperRef: { current: null },
      fileEditorKeymap: "default",
      isSearchOpen: searchOpen(),
      isSymbolsOpen: symbolsOpen(),
      setEditorViewReadyNonce: () => probe(`${state.id}:viewReady`)(),
      setIsSearchOpen: (open) => searchOpen.set(open instanceof Function ? open(searchOpen()) : open),
      setIsSymbolsOpen: (open) => symbolsOpen.set(open instanceof Function ? open(symbolsOpen()) : open),
    },
    fileComments: { editingDraftId: null, lineSelection: state.selection ?? null, onLineNumberSelectionChange: () => undefined },
    fileDocument: { filePositionKey: state.id, loadedFilePath: `/repo/${state.id}.ts` },
    fileEditorExtensions: { applyGitBaseline: () => undefined, editorExtensions: {} },
    fileKinds: { canEdit: state.canEdit },
    filePreviewRendering: { blockWidgets: [] },
    mobileKeyboard: { nudgeEditorSelectionAboveKeyboard: () => undefined },
    navigationMask: { shouldMaskEditorForPendingNavigation: state.masked === true },
    isMobile: state.isMobile === true,
    t,
    visible: true,
    markDetachableEditor: () => {
      probe(`${state.id}:markDetachableEditor`)();
      return () => undefined;
    },
    testID: state.id,
  });
  return () => renderFileSourceEditor(args());
}

export function RenderFileSourceEditorFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {renderFileSourceEditorStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <Editor state={state} />
        </View>
      ))}
    </View>
  );
}
