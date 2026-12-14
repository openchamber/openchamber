import { useArtifactPreview } from "@/components/views/files/view/useArtifactPreview";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { USE_ARTIFACT_PREVIEW_ERROR, useArtifactPreviewStates } from "../../../src/ui/use-artifact-preview.states";
import type { UseArtifactPreviewState } from "../../../src/ui/use-artifact-preview.states";

type Args = Parameters<typeof useArtifactPreview>[0];

function Preview({ state }: { state: UseArtifactPreviewState }) {
  const { t } = useI18n();
  const args: Args = {
    draft: { draftContent: "" },
    fileSaving: { editDraft: () => undefined },
    fileAssets: {
      assetAuthErrorFallback: "", binaryFileActions: null, downloadButton: null, imageSrc: "", isPdfAssetAuthLoading: false,
      loadDataBytes: async () => new Uint8Array(), loadOfficeBytes: async () => new Uint8Array(), maxDataBytes: 1_000_000, pdfSrc: "",
      rawAsset: { renew: () => undefined }, saveOfficeBytes: async () => undefined, tableDelimiter: undefined,
    },
    fileDocument: {
      artifactSize: 2048, fileContent: "", fileContentRevision: 0,
      fileError: state.scenario === "error" ? USE_ARTIFACT_PREVIEW_ERROR : null, fileLoading: state.scenario === "loading",
    },
    fileFreshness: { reloadSelectedFile: () => undefined },
    fileKinds: {
      canEdit: false, isMermaid: false, isNotebook: false, isSelectedFont: false, isSelectedImage: false, isSelectedMedia: false,
      isSelectedPdf: false, isSelectedVideo: false, isSvgSource: false, isTable: false, isUnsupportedBinary: state.scenario === "binary",
    },
    imageFullscreen: { available: false, setOpen: () => undefined },
    imageNavigation: { imageNeighbors: undefined },
    layout: { suppressFileLoadingIndicator: false },
    tabs: { selectedFile: state.file, selectedFileIsOutsideWorkspace: false },
    viewModes: { mermaidViewMode: "preview", tableViewMode: "table" },
    files: {},
    t,
  };
  const { artifactPreview, fileLoadingState, renderFileErrorState } = useArtifactPreview(args);
  return (
    <div data-testid={state.id} className="h-48">
      {state.scenario === "error" ? renderFileErrorState(state.file) : state.scenario === "loading" ? fileLoadingState : artifactPreview}
    </div>
  );
}

export function UseArtifactPreviewFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {useArtifactPreviewStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Preview state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
