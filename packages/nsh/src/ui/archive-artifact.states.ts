export type ArchiveFile = { name: string; text?: string; bytes?: readonly number[] };

export type ArchiveArtifactState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  load: "ready" | "loading" | "failed";
  files: readonly ArchiveFile[];
  props: {
    name: string;
    path: string;
    sizeBytes: number | null;
  };
};

const FILES: readonly ArchiveFile[] = [
  { name: "README.md", text: "# Release bundle\n\nUnpack it next to the app.\n" },
  { name: "src/main.ts", text: "export const main = () => console.log(\"ready\");\n" },
  { name: "src/util/format.ts", text: "export const format = (value: number) => value.toFixed(2);\n" },
  { name: "assets/blob.bin", bytes: [0, 159, 146, 150, 0, 0, 1, 2, 3, 255, 0, 7] },
];

const props = { name: "release.zip", path: "/workspace/openchamber/dist/release.zip", sizeBytes: 2_480 };

const state = (id: string, extra: Partial<ArchiveArtifactState> = {}): ArchiveArtifactState => ({
  id, width: 420, height: 260, direction: "ltr", load: "ready", files: FILES, props, ...extra,
});

export const archiveArtifactStates: readonly ArchiveArtifactState[] = [
  state("archive-artifact-base"),
  state("archive-artifact-loading", { load: "loading" }),
  state("archive-artifact-failed", { load: "failed" }),
  state("archive-artifact-empty", { files: [], props: { ...props, sizeBytes: 22 } }),
  state("archive-artifact-long", { files: [{ name: "a/very/long/path/inside/the/archive/that/runs/past/the/row/and/truncates/notes.txt", text: "notes\n" }] }),
  state("archive-artifact-narrow", { width: 200 }),
  state("archive-artifact-rtl", { direction: "rtl", files: [{ name: "اقرأني.txt", text: "مرحبا\n" }] }),
];

export const archiveFileBytes = (file: ArchiveFile): Uint8Array => (file.bytes ? new Uint8Array(file.bytes) : new TextEncoder().encode(file.text ?? ""));
