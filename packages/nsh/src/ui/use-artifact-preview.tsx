import { computed, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { TableDelimiter } from "@/components/views/files/previews/delimitedText";
import type { FileNode } from "@/components/views/files/view/fileViewTypes";
import { MAX_OFFICE_PREVIEW_BYTES } from "@/lib/fileOpenLimits";
import { isArchiveFile, isDataFile, isDelimitedTableFile, isOfficePreviewFile } from "@/lib/toolHelpers";

import { openDataFileDocument } from "../host/data-documents";
import { t } from "../lib/i18n";
import { ArchiveArtifact } from "./archive-artifact";
import { BinaryArtifact } from "./binary-artifact";
import { Button } from "./button";
import { ContentLoadingState, ContentState } from "./content-state";
import { DataFileArtifact } from "./data-file-artifact";
import type { ReadPieces } from "./data-file-artifact";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FontArtifact } from "./font-artifact";
import { Icon } from "./icon";
import { ImageArtifact } from "./image-artifact";
import { MediaArtifact } from "./media-artifact";
import { MermaidDiagram } from "./mermaid-diagram";
import { NotebookArtifact } from "./notebook-artifact";
import { OfficeArtifact } from "./office-artifact";
import { PdfArtifact } from "./pdf-artifact";
import { TableArtifact } from "./table-artifact";
import { Tooltip } from "./tooltip";

type ImageArtifactProps = Parameters<typeof ImageArtifact>[0];
type ImageChrome = { barClassName?: ImageArtifactProps["barClassName"]; fullscreen?: ImageArtifactProps["fullscreen"]; lead?: ImageArtifactProps["lead"] };
type Download = Parameters<typeof PdfArtifact>[0]["download"];
type BinaryActions = Parameters<typeof BinaryArtifact>[0]["download"];
type LoadBytes = Parameters<typeof ArchiveArtifact>[0]["loadBytes"];
type SaveBytes = Parameters<typeof OfficeArtifact>[0]["onSave"];

export type ArtifactPreviewArgs = {
  draft: { draftContent: string };
  fileSaving: { editDraft: (content: string) => void };
  fileAssets: {
    assetAuthErrorFallback: string;
    binaryFileActions: BinaryActions;
    downloadButton: Download;
    imageSrc: string;
    isPdfAssetAuthLoading: boolean;
    loadDataBytes: LoadBytes;
    loadOfficeBytes: LoadBytes;
    readDataPieces: ReadPieces;
    maxDataBytes: number;
    pdfSrc: string;
    rawAsset: { renew: () => Promise<string> };
    saveOfficeBytes: SaveBytes;
    tableDelimiter: TableDelimiter;
  };
  fileDocument: { artifactSize: number | null; fileContent: string; fileContentRevision: number; fileError: string | null; fileLoading: boolean };
  fileFreshness: { reloadSelectedFile: () => void };
  fileKinds: {
    canEdit: boolean;
    isMermaid: boolean;
    isNotebook: boolean;
    isSelectedFont: boolean;
    isSelectedImage: boolean;
    isSelectedMedia: boolean;
    isSelectedPdf: boolean;
    isSelectedVideo: boolean;
    isSvgSource: boolean;
    isTable: boolean;
    isUnsupportedBinary: boolean;
  };
  imageFullscreen: { available: boolean; setOpen: (open: boolean) => void };
  imageNavigation: { imageNeighbors: ImageArtifactProps["neighbors"] };
  layout: { suppressFileLoadingIndicator: boolean };
  tabs: { selectedFile: FileNode | null; selectedFileIsOutsideWorkspace: boolean };
  viewModes: { mermaidViewMode: "preview" | "edit"; tableViewMode: "table" | "text" };
  files: { uploadFile?: unknown };
  tableContent?: () => JSX.Element;
  mediaContent?: () => JSX.Element;
  documentContent?: () => JSX.Element;
  t?: unknown;
};

export function FileTablePreview(props: { args: () => ArtifactPreviewArgs }) {
  const canEdit = () => props.args().fileKinds.canEdit;
  const edit = (content: string) => props.args().fileSaving.editDraft(content);
  return (
    <ErrorBoundary fallback={<ContentState title={t("filesView.error.previewUnavailable")} />}>
      <TableArtifact
        path={props.args().tabs.selectedFile?.path ?? ""}
        content={canEdit() ? props.args().draft.draftContent : props.args().fileDocument.fileContent}
        delimiter={props.args().fileAssets.tableDelimiter}
        sizeBytes={props.args().fileDocument.artifactSize}
        onContentChange={canEdit() ? edit : undefined}
      />
    </ErrorBoundary>
  );
}

export function FileMediaPreview(props: { args: () => ArtifactPreviewArgs }) {
  return (
    <MediaArtifact
      kind={props.args().fileKinds.isSelectedVideo ? "video" : "audio"}
      src={props.args().fileAssets.pdfSrc}
      renewSrc={() => props.args().fileAssets.rawAsset.renew()}
      name={props.args().tabs.selectedFile?.name ?? ""}
      sizeBytes={props.args().fileDocument.artifactSize}
      download={props.args().fileAssets.downloadButton}
    />
  );
}

type DocumentKind = "pdf" | "font" | "archive" | "data" | "office";

export function documentKindOf({ fileAssets, fileDocument, fileKinds, tabs }: ArtifactPreviewArgs): DocumentKind | null {
  const path = tabs.selectedFile?.path;
  if (!path || (fileKinds.isSelectedImage && !fileKinds.isSvgSource)) return null;
  if (fileKinds.isSelectedPdf) return "pdf";
  if (fileKinds.isSelectedMedia) return null;
  if (fileKinds.isSelectedFont) return "font";
  if (!fileKinds.isUnsupportedBinary) return null;
  const size = fileDocument.artifactSize ?? 0;
  if (isArchiveFile(path) && size <= MAX_OFFICE_PREVIEW_BYTES) return "archive";
  if ((isDataFile(path) || isDelimitedTableFile(path)) && size <= fileAssets.maxDataBytes) return "data";
  return isOfficePreviewFile(path) && size <= MAX_OFFICE_PREVIEW_BYTES ? "office" : null;
}

export function FileDocumentPreview(props: { kind: DocumentKind; args: () => ArtifactPreviewArgs }) {
  const assets = () => props.args().fileAssets;
  const file = untracked(() => props.args().tabs.selectedFile);
  const name = file?.name ?? "";
  const path = file?.path ?? "";
  const sizeBytes = computed(() => props.args().fileDocument.artifactSize);
  const src = computed(() => assets().pdfSrc);
  const loadDataBytes: ArtifactPreviewArgs["fileAssets"]["loadDataBytes"] = (path, signal) => untracked(assets).loadDataBytes(path, signal);
  const loadOfficeBytes: ArtifactPreviewArgs["fileAssets"]["loadOfficeBytes"] = (path, signal) => untracked(assets).loadOfficeBytes(path, signal);
  const readDataPieces: ArtifactPreviewArgs["fileAssets"]["readDataPieces"] = (path, signal, onPiece) => untracked(assets).readDataPieces(path, signal, onPiece);
  const savable = computed(() => Boolean(props.args().files.uploadFile) && !props.args().tabs.selectedFileIsOutsideWorkspace);
  const save: SaveBytes = (target, bytes) => untracked(assets).saveOfficeBytes?.(target, bytes) ?? Promise.resolve(false);
  const bounded = (preview: JSX.Element) => (
    <ErrorBoundary fallback={<ContentState title={t("filesView.error.previewUnavailable")} />}>{preview}</ErrorBoundary>
  );
  switch (untracked(() => props.kind)) {
    case "pdf": return <PdfArtifact src={src()} name={name} sizeBytes={sizeBytes()} download={assets().downloadButton} />;
    case "font": return <FontArtifact src={src()} path={path} loadBytes={loadDataBytes} name={name} sizeBytes={sizeBytes()} />;
    case "archive": return <ArchiveArtifact name={name} path={path} sizeBytes={sizeBytes()} loadBytes={loadOfficeBytes} actions={assets().binaryFileActions} />;
    case "data": return bounded(<DataFileArtifact name={name} path={path} sizeBytes={sizeBytes()} readPieces={readDataPieces} openDocument={openDataFileDocument} actions={assets().binaryFileActions} />);
    case "office": return bounded(<OfficeArtifact name={name} path={path} sizeBytes={sizeBytes()} loadBytes={loadOfficeBytes} actions={assets().binaryFileActions} onSave={savable() ? save : undefined} />);
  }
}

export function useArtifactPreview(args: ArtifactPreviewArgs) {
  const { assetAuthErrorFallback, binaryFileActions, downloadButton, imageSrc, isPdfAssetAuthLoading } = args.fileAssets;
  const { artifactSize, fileContent, fileError, fileLoading } = args.fileDocument;
  const { reloadSelectedFile } = args.fileFreshness;
  const { isMermaid, isNotebook, isSelectedImage, isSelectedMedia, isSvgSource, isTable, isUnsupportedBinary } = args.fileKinds;
  const { imageNeighbors } = args.imageNavigation;
  const { suppressFileLoadingIndicator } = args.layout;
  const { selectedFile } = args.tabs;
  const { mermaidViewMode, tableViewMode } = args.viewModes;

  const renderImageArtifact = (file: FileNode, chrome: ImageChrome) => (
    <ImageArtifact
      src={imageSrc}
      name={file.name}
      sizeBytes={artifactSize}
      neighbors={imageNeighbors}
      onRetry={reloadSelectedFile}
      download={downloadButton}
      {...chrome}
    />
  );

  let showsTable = false;
  const renderArtifactPreview = (file: FileNode): JSX.Element => {
    if (isSelectedImage && !isSvgSource) {
      return renderImageArtifact(file, {
        fullscreen: args.imageFullscreen.available ? { active: false, toggle: () => args.imageFullscreen.setOpen(true) } : undefined,
      });
    }
    const documentKind = documentKindOf(args);
    if (documentKind) return args.documentContent?.() ?? <FileDocumentPreview kind={documentKind} args={() => args} />;
    if (isSelectedMedia) {
      return args.mediaContent?.() ?? <FileMediaPreview args={() => args} />;
    }
    if (isUnsupportedBinary) {
      return (
        <BinaryArtifact
          name={file.name}
          path={file.path}
          sizeBytes={artifactSize}
          download={binaryFileActions}
          description={isOfficePreviewFile(file.path) || isArchiveFile(file.path) || isDataFile(file.path) || isDelimitedTableFile(file.path) ? t("filesView.artifact.office.tooLarge") : undefined}
        />
      );
    }
    if (isNotebook && tableViewMode === "table") return <NotebookArtifact content={fileContent} sizeBytes={artifactSize} />;
    if (isTable && tableViewMode === "table") {
      showsTable = true;
      return args.tableContent?.() ?? <FileTablePreview args={() => args} />;
    }
    if (isMermaid && mermaidViewMode === "preview") {
      return (
        <View class="h-full min-h-0 overflow-hidden">
          <ErrorBoundary
            fallback={
              <View class="m-3 rounded-md bg-destructive/10 px-3 py-2">
                <Text class="mb-1 font-medium text-destructive">{t("filesView.error.previewUnavailable")}</Text>
                <Text class="text-[14px] leading-[20px] text-muted-foreground">{t("filesView.error.switchToEditMode")}</Text>
              </View>
            }
          >
            <MermaidDiagram code={fileContent} language="mermaid" isIncomplete={false} fill />
          </ErrorBoundary>
        </View>
      );
    }
    return null;
  };

  const artifactPreview = selectedFile && !fileLoading && !isPdfAssetAuthLoading && !fileError ? renderArtifactPreview(selectedFile) : null;

  const fileLoadingState = suppressFileLoadingIndicator
    ? <View class="h-full" />
    : <ContentLoadingState label={t("filesView.artifact.state.loading")} />;

  const renderFileErrorState = (file: FileNode) => (
    <ContentState
      icon={<Icon name="error-warning" class="size-10 text-status-error" />}
      title={t("filesView.artifact.state.readFailed", { name: file.name })}
      description={fileError && fileError !== assetAuthErrorFallback ? fileError : undefined}
      actions={
        <Tooltip sideOffset={6} content={<Text>{t("contextTooltips.files.retryFile")}</Text>}>
          <Button variant="outline" size="sm" onPress={reloadSelectedFile}>
            <Icon name="refresh" class="me-2 size-4" />
            <Text>{t("filesView.artifact.state.retry")}</Text>
          </Button>
        </Tooltip>
      }
    />
  );

  return { artifactPreview, showsTable, fileLoadingState, renderFileErrorState, renderImageArtifact };
}
