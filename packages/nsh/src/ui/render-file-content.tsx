import { Text, View } from "nsh";
import type { JSX } from "nsh";

import type { FileNode, PreviewViewMode, TextViewMode } from "@/components/views/files/view/fileViewTypes";

import { DiagramEditor } from "./diagram-editor";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { JsonTreeView } from "./json-tree/json-tree-view";
import { t } from "../lib/i18n";

export type FileContentOptions = {
  artifacts: { artifactPreview?: JSX.Element; showsTable?: boolean; fileLoadingState?: JSX.Element; renderFileErrorState: (file: FileNode) => JSX.Element };
  diagram: { diagramEditorRef?: (handle: { getXml: () => string } | null) => void; drawioRemountNonce: number };
  draft: { draftContent: string };
  fileAssets: { isPdfAssetAuthLoading: boolean };
  fileCanvas: { canvasElement?: JSX.Element };
  fileDocument: { editorDocumentPath: string | null; fileContent: string; fileError: string | null; fileLoading: boolean };
  fileKinds: { canUseShikiFileView: boolean; isDrawio: boolean; isHtml: boolean; isJson: boolean; isMarkdown: boolean };
  filePreviewModes: { diagramEditorXml: string; getMdViewMode: () => PreviewViewMode; handleDiagramChange: (xml: string) => void };
  filePreviewRendering: { renderShikiFileView: (file: FileNode, draft: string) => JSX.Element; showCanvas: boolean };
  tabs: { selectedFile: FileNode | null };
  viewModes: { drawioViewMode: PreviewViewMode; htmlViewMode: PreviewViewMode; jsonViewMode: "tree" | "text"; textViewMode: TextViewMode };
  htmlContent: () => JSX.Element;
  markdownContent: () => JSX.Element;
  sourceEditor: () => JSX.Element;
  testID?: string;
};

function JsonContent(props: { content: string; testID?: string }) {
  return (
    <ErrorBoundary fallback={
      <View testID={props.testID ? `${props.testID}-fallback` : undefined} class="rounded-[6px] bg-destructive/10 px-3 py-2">
        <Text class="mb-1 font-medium text-destructive">{t("filesView.error.jsonViewerUnavailable")}</Text>
        <Text class="text-[14px] leading-[20px] text-muted-foreground">{t("filesView.error.switchToTextMode")}</Text>
      </View>
    }>
      <View class="h-full min-h-0">
        <JsonTreeView testID={props.testID} class="h-full" jsonString={props.content} format="jsonc" initiallyExpandedDepth={2} labels={{
          emptyJson: t("jsonTreeView.error.emptyJson"), invalidJson: t("jsonTreeView.error.invalidJson"), invalidJsonTitle: t("jsonTreeView.error.invalidJsonTitle"),
          expandAll: t("jsonTreeView.actions.expandAll"), collapseAll: t("jsonTreeView.actions.collapseAll"),
        }} />
      </View>
    </ErrorBoundary>
  );
}

export type FileContentBranch = "none" | "loading" | "error" | "canvas" | "artifact" | "table" | "diagram" | "json" | "markdown" | "html" | "code-view" | "source";

export function fileContentBranch(options: Omit<FileContentOptions, "htmlContent" | "markdownContent" | "sourceEditor" | "testID">): FileContentBranch {
  const { artifacts, fileDocument, fileKinds, filePreviewModes, filePreviewRendering, tabs, viewModes } = options;
  if (!tabs.selectedFile) return "none";
  if (fileDocument.fileLoading || options.fileAssets.isPdfAssetAuthLoading) return "loading";
  if (fileDocument.fileError) return "error";
  if (filePreviewRendering.showCanvas) return "canvas";
  if (artifacts.artifactPreview) return artifacts.showsTable ? "table" : "artifact";
  if (fileKinds.isDrawio && viewModes.drawioViewMode === "preview") return "diagram";
  if (fileKinds.isJson && viewModes.jsonViewMode === "tree") return "json";
  if (fileKinds.isMarkdown && filePreviewModes.getMdViewMode() === "preview") return "markdown";
  if (fileKinds.isHtml && viewModes.htmlViewMode === "preview") return "html";
  if (fileKinds.canUseShikiFileView && viewModes.textViewMode === "view") return "code-view";
  return "source";
}

export function renderFileContent(options: FileContentOptions): JSX.Element {
  const { artifacts, diagram, draft, fileDocument, filePreviewModes, filePreviewRendering, tabs } = options;
  const file = tabs.selectedFile;
  const branch = fileContentBranch(options);
  if (!file || branch === "none") return <Text class="p-3 text-muted-foreground">{t("filesView.editor.pickFileFromTree")}</Text>;
  if (branch === "loading") return artifacts.fileLoadingState;
  if (branch === "error") return artifacts.renderFileErrorState(file);
  if (branch === "canvas") return options.fileCanvas.canvasElement;
  if (branch === "artifact" || branch === "table") return artifacts.artifactPreview;
  if (branch === "diagram") {
    return (
      <View testID={options.testID ? `${options.testID}-diagram` : undefined} class="h-full min-h-[400px] overflow-hidden">
        <Each of={[`${fileDocument.editorDocumentPath ?? file.path}:${diagram.drawioRemountNonce}`]}>{() => <DiagramEditor
          ref={diagram.diagramEditorRef}
          xml={filePreviewModes.diagramEditorXml}
          onChange={filePreviewModes.handleDiagramChange}
        />}</Each>
      </View>
    );
  }
  if (branch === "json") return <JsonContent testID={options.testID ? `${options.testID}-json` : undefined} content={fileDocument.fileContent} />;
  if (branch === "markdown") return options.markdownContent();
  if (branch === "html") return options.htmlContent();
  if (branch === "code-view") return filePreviewRendering.renderShikiFileView(file, draft.draftContent);
  return options.sourceEditor();
}
