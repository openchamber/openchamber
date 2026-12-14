import type { BinaryArtifactProps } from "./binary-artifact";

type BinaryArtifactState = {
  id: string;
  props: Pick<BinaryArtifactProps, "name" | "path" | "sizeBytes" | "description">;
  width?: number;
  direction?: "rtl";
  descriptionKey?: "filesView.artifact.archive.unreadable" | "filesView.artifact.office.tooLarge";
  actions?: "download" | "disabled-download-and-open";
};

export const binaryArtifactLocale = "fr";
export const binaryArtifactFrame = { width: 380, height: 244, gap: 12, padding: 16 };

export const binaryArtifactStates: readonly (readonly BinaryArtifactState[])[] = [
  [
    {
      id: "binary-artifact-base",
      props: { name: "backup", path: "/exports/backup.ZIP", sizeBytes: 1536 },
      actions: "download",
    },
    {
      id: "binary-artifact-extension-only",
      props: { name: "report.doc", path: "C:\\exports\\report.doc", sizeBytes: null },
    },
    {
      id: "binary-artifact-size-only",
      props: { name: "snapshot", path: "/exports.v2/snapshot", sizeBytes: 0 },
    },
  ],
  [
    {
      id: "binary-artifact-no-metadata",
      props: { name: ".backup", path: "/exports/.backup", sizeBytes: null },
    },
    {
      id: "binary-artifact-unreadable",
      props: { name: "damaged.zip", path: "/exports/damaged.zip", sizeBytes: -1 },
      descriptionKey: "filesView.artifact.archive.unreadable",
    },
    {
      id: "binary-artifact-empty-description",
      props: { name: "asset.bin", path: "/exports/asset.bin", sizeBytes: 42, description: "" },
    },
  ],
  [
    {
      id: "binary-artifact-disabled",
      props: { name: "legacy.doc", path: "/exports/legacy.doc", sizeBytes: null },
      actions: "disabled-download-and-open",
    },
    {
      id: "binary-artifact-narrow",
      props: {
        name: "North Atlantic survey archive and calibration data.zip",
        path: "/exports/North Atlantic survey archive and calibration data.zip",
        sizeBytes: 2 * 1024 ** 3,
      },
      width: 244,
      descriptionKey: "filesView.artifact.office.tooLarge",
    },
    {
      id: "binary-artifact-rtl",
      props: { name: "recording.wav", path: "/exports/recording.wav", sizeBytes: 10 * 1024 ** 2 },
      direction: "rtl",
    },
  ],
];
