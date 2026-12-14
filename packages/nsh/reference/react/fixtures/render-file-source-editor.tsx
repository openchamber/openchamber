import * as React from "react";

import { renderFileSourceEditor } from "@/components/views/files/view/renderFileSourceEditor";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { renderFileSourceEditorStates, type RenderFileSourceEditorFixtureState } from "../../../src/ui/render-file-source-editor.states";

const noop = () => undefined;

function Editor({ state }: { state: RenderFileSourceEditorFixtureState }) {
  const { t } = useI18n();
  const [draft, setDraft] = React.useState(state.content);
  const [isSearchOpen, setIsSearchOpen] = React.useState(false);
  const [isSymbolsOpen, setIsSymbolsOpen] = React.useState(false);
  const [, setEditorViewReadyNonce] = React.useState(0);
  const editorViewRef = React.useRef(null);
  const editorWrapperRef = React.useRef<HTMLDivElement | null>(null);
  return renderFileSourceEditor({
    draft: { draftContent: draft },
    fileSaving: { editDraft: setDraft },
    editor: { editorViewRef, editorWrapperRef, fileEditorKeymap: "default", isSearchOpen, isSymbolsOpen, setEditorViewReadyNonce, setIsSearchOpen, setIsSymbolsOpen },
    fileComments: { lineNumbersConfig: {}, lineSelection: state.selection ?? null },
    fileDocument: { filePositionKey: state.id },
    fileEditorExtensions: { applyGitBaseline: noop, editorExtensions: [] },
    fileKinds: { canEdit: state.canEdit },
    filePreviewRendering: { blockWidgets: [] },
    mobileKeyboard: { nudgeEditorSelectionAboveKeyboard: noop },
    navigationMask: { shouldMaskEditorForPendingNavigation: state.masked === true },
    isMobile: state.isMobile === true,
    t,
    visible: true,
  });
}

function tag(root: HTMLElement) {
  for (const state of renderFileSourceEditorStates) {
    const wrapper = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!wrapper) continue;
    wrapper.setAttribute("data-testid", state.id);
    if (state.masked) wrapper.lastElementChild?.setAttribute("data-testid", `${state.id}-mask`);
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function RenderFileSourceEditorFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
          {renderFileSourceEditorStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
              <Editor state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
