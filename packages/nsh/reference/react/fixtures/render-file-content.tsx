import { useRef } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { renderFileContent } from "@/components/views/files/view/renderFileContent";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { contentSlots, graphicXml, renderFileContentState, stateInputs } from "../../../src/ui/render-file-content.states";
import { Tagger } from "./tag";

const state = renderFileContentState(new URLSearchParams(location.search).get("state") ?? "");
const slot = (name: keyof typeof contentSlots) => <div data-testid={`${state.id}-${name}`}>{contentSlots[name]}</div>;

function Content() {
  const { t } = useI18n();
  const diagramEditorRef = useRef<{ getXml: () => string } | null>(null);
  return (
    <div data-testid={state.id} dir={state.direction} style={{ width: state.width, height: 440 }}>
      {renderFileContent({
        ...stateInputs(state),
        t,
        artifacts: {
          artifactPreview: state.artifact ? slot("artifact") : null,
          fileLoadingState: slot("loading"),
          renderFileErrorState: (file) => <div data-testid={`${state.id}-failure`}>{`${file.name}: ${state.error}`}</div>,
        },
        diagram: { drawioRemountNonce: 0, diagramEditorRef },
        fileCanvas: { canvasElement: slot("canvas") },
        filePreviewModes: { diagramEditorXml: graphicXml, getMdViewMode: () => state.edit ? "edit" : "preview", handleDiagramChange: () => undefined },
        filePreviewRendering: {
          showCanvas: state.canvas,
          renderShikiFileView: (file, draft) => <div data-testid={`${state.id}-shiki`}>{`${file.path} — ${draft}`}</div>,
        },
        htmlContent: () => slot("html"),
        markdownContent: () => slot("markdown"),
        sourceEditor: () => slot("source"),
      })}
    </div>
  );
}

export function RenderFileContentFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ padding: 16 }}>
          <Content />
          <Tagger apply={(root) => {
            const scope = root.querySelector(`[data-testid="${state.id}"]`);
            const labels = useI18nStore.getState().dictionary;
            const buttons = [...scope?.querySelectorAll("button") ?? []];
            for (const [id, label] of [["expand", labels["jsonTreeView.actions.expandAll"]], ["collapse", labels["jsonTreeView.actions.collapseAll"]]]) {
              buttons.find((button) => button.textContent?.trim() === label)?.setAttribute("data-testid", `${state.id}-json-${id}`);
            }
          }} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
