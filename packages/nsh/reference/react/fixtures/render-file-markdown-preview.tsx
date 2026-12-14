import React from "react";

import { renderFileMarkdownPreview } from "@/components/views/files/view/renderFileMarkdownPreview";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { renderFileMarkdownPreviewStates, type RenderFileMarkdownPreviewState } from "../../../src/ui/render-file-markdown-preview.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function Preview({ state }: { state: RenderFileMarkdownPreviewState }) {
  const { t } = useI18n();
  const markdownPreviewRef = React.useRef<HTMLDivElement | null>(null);
  const mdPreviewContainerRef = React.useRef<HTMLDivElement | null>(null);
  return renderFileMarkdownPreview({
    fileComments: { markdownPreviewRef },
    fileDocument: { fileContent: state.content },
    fileEditorExtensions: { previewFontStyle: {} },
    filePreviewRendering: { markdownDocumentAssets: undefined, setMainMarkdownScroller: noop },
    markdownPreview: {
      focusMdPreviewContainer: noop,
      mdPreviewContainerRef,
      mdPreviewFindFocusNonce: 0,
      mdPreviewFindOpen: false,
      mdPreviewOutlineOpen: false,
      setMdPreviewFindOpen: noop,
      setMdPreviewOutlineOpen: noop,
    },
    tabs: { selectedFile: state.path ? { path: state.path, name: state.path.split("/").at(-1) ?? state.path, type: "file" } : null },
    t,
  });
}

const tag = (root: HTMLElement) => {
  for (const { id } of renderFileMarkdownPreviewStates) {
    const top = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!top) continue;
    top.setAttribute("data-testid", id);
    top.querySelector(".oc-file-preview")?.setAttribute("data-testid", `${id}-scroller`);
    top.querySelector(".bg-status-warning\\/10")?.setAttribute("data-testid", `${id}-large-warning`);
  }
};

export function RenderFileMarkdownPreviewFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {renderFileMarkdownPreviewStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
            <Preview state={state} />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
