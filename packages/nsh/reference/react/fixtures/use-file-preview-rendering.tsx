import { useMemo, useRef } from "react";

import { useFilePreviewRendering } from "@/components/views/files/view/useFilePreviewRendering";
import { I18nProvider } from "@/lib/i18n";
import { themes } from "@/lib/theme/themes";

import { previewResultText, useFilePreviewRenderingStates } from "../../../src/ui/use-file-preview-rendering.states";
import type { UseFilePreviewRenderingState } from "../../../src/ui/use-file-preview-rendering.states";

type Args = Parameters<typeof useFilePreviewRendering>[0];

const noop = () => undefined;

function PreviewFrame({ state }: { state: UseFilePreviewRenderingState }) {
  const markdownPreviewRef = useRef<HTMLDivElement | null>(null);
  const mdPreviewContainerRef = useRef<HTMLDivElement | null>(null);
  const variant = state.variant ?? "light";
  const currentTheme = themes.find((theme) => theme.metadata.variant === variant) ?? themes[0];
  const file = useMemo(() => ({ name: state.file.name, path: state.file.path, type: "file" as const }), [state.file]);
  const args: Args = {
    draft: { draftContent: state.content },
    editor: { wrapLines: state.wrapLines },
    fileComments: {
      cancel: noop,
      commentText: "",
      deleteDraft: noop,
      editingDraftId: null,
      filesLineDrafts: [],
      handleSaveComment: noop,
      isDragging: false,
      lineSelection: state.lineSelection ?? null,
      markdownPreviewRef,
      setCommentText: noop,
      setLineSelection: noop,
      startEdit: noop,
    },
    fileDocument: {
      fileError: state.fileError ?? null,
      fileLoading: state.fileLoading ?? false,
      filePositionKey: state.file.path,
      loadedFilePath: state.loadedFilePath ?? state.file.path,
    },
    fileEditorExtensions: { editorCode: null, pierreTheme: { light: "pierre-light", dark: "pierre-dark" } },
    fileKinds: {
      canMountCanvas: state.canMountCanvas ?? false,
      canUseShikiFileView: true,
      hasCanvas: state.hasCanvas ?? false,
      isJson: state.isJson ?? false,
      isMarkdown: state.isMarkdown ?? false,
    },
    filePreviewModes: { getMdViewMode: () => state.mdViewMode ?? "edit" },
    markdownPreview: { mdPreviewContainerRef },
    scope: { panelRoot: "/workspace/openchamber", root: "/workspace/openchamber" },
    tabs: { selectedFile: file, selectedFilePath: state.file.path },
    themes: { currentTheme },
    viewModes: {
      canvasViewMode: state.canvasViewMode ?? "preview",
      jsonViewMode: state.jsonViewMode ?? "text",
      mdViewMode: state.mdViewMode ?? "edit",
      textViewMode: state.textViewMode ?? "view",
    },
  };
  const rendering = useFilePreviewRendering(args);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <div data-testid={`${state.id}-result`} className="text-[12px] leading-[16px] text-muted-foreground">
        {previewResultText({
          showCanvas: rendering.showCanvas,
          isLargeFile: rendering.isLargeFile,
          assetsColorScheme: rendering.markdownDocumentAssets?.colorScheme ?? null,
          widgetCount: rendering.blockWidgets.length,
        })}
      </div>
      <div data-testid={state.id} ref={rendering.setMainPreviewScroller} className="w-full overflow-auto" style={{ height: state.height }}>
        {rendering.renderShikiFileView(file, state.content)}
      </div>
    </div>
  );
}

export function UseFilePreviewRenderingFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {useFilePreviewRenderingStates.map((state) => (
          <PreviewFrame key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
