import type { FileNode } from "@/components/views/files/view/fileViewTypes";

export type ArtifactPreviewScenario = "error" | "loading" | "binary";

export type UseArtifactPreviewState = { id: string; width: number; direction: "ltr" | "rtl"; scenario: ArtifactPreviewScenario; file: FileNode };

const FILE: FileNode = { name: "report.bin", path: "/work/openchamber/report.bin", type: "file", extension: "bin" };

export const useArtifactPreviewStates: readonly UseArtifactPreviewState[] = [
  { id: "use-artifact-preview-error", width: 480, direction: "ltr", scenario: "error", file: FILE },
  { id: "use-artifact-preview-loading", width: 480, direction: "ltr", scenario: "loading", file: FILE },
  { id: "use-artifact-preview-binary", width: 480, direction: "ltr", scenario: "binary", file: FILE },
];

export const USE_ARTIFACT_PREVIEW_ERROR = "Permission denied while reading the file";
