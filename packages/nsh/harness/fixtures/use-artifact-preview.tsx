import { View } from "nsh";

import { useArtifactPreview } from "../../src/ui/use-artifact-preview";
import type { ArtifactPreviewArgs } from "../../src/ui/use-artifact-preview";
import { USE_ARTIFACT_PREVIEW_ERROR, useArtifactPreviewStates } from "../../src/ui/use-artifact-preview.states";
import type { UseArtifactPreviewState } from "../../src/ui/use-artifact-preview.states";
import { probe } from "../probe";

const argsFor = (state: UseArtifactPreviewState): ArtifactPreviewArgs => ({
  draft: { draftContent: "" },
  fileSaving: { editDraft: () => undefined },
  fileAssets: {
    assetAuthErrorFallback: "",
    binaryFileActions: null,
    downloadButton: null,
    imageSrc: "",
    isPdfAssetAuthLoading: false,
    loadDataBytes: async () => new Uint8Array(),
    readDataPieces: async () => {},
    loadOfficeBytes: async () => new Uint8Array(),
    maxDataBytes: 1_000_000,
    pdfSrc: "",
    rawAsset: { renew: async () => "" },
    saveOfficeBytes: undefined,
    tableDelimiter: ",",
  },
  fileDocument: {
    artifactSize: 2048,
    fileContent: "",
    fileContentRevision: 0,
    fileError: state.scenario === "error" ? USE_ARTIFACT_PREVIEW_ERROR : null,
    fileLoading: state.scenario === "loading",
  },
  fileFreshness: { reloadSelectedFile: probe(`${state.id}:reload`) },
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
});

function Preview(props: { state: UseArtifactPreviewState }) {
  const { artifactPreview, fileLoadingState, renderFileErrorState } = useArtifactPreview(argsFor(props.state));
  const scenario = props.state.scenario;
  return (
    <View testID={props.state.id} class="h-48">
      {scenario === "error" ? renderFileErrorState(props.state.file) : scenario === "loading" ? fileLoadingState : artifactPreview}
    </View>
  );
}

export function UseArtifactPreviewFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {useArtifactPreviewStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Preview state={state} />
        </View>
      ))}
    </View>
  );
}
