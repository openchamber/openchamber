import type { FileNode } from "@/components/views/files/view/fileViewTypes";

type Scenario = {
  id: string;
  file: FileNode | null;
  loading?: boolean;
  error?: string;
  open?: boolean;
  width?: number;
  direction?: "rtl";
};

const mountain = { name: "mountain.png", path: "/repo/mountain.png", type: "file" } satisfies FileNode;
export const imageFullscreenStates = [
  { id: "ready", file: mountain },
  { id: "closed", file: mountain, open: false },
  { id: "loading", file: mountain, loading: true },
  { id: "error", file: mountain, error: "The file was removed" },
  { id: "error-while-loading", file: mountain, loading: true, error: "The file was removed" },
  { id: "no-selection", file: null },
  { id: "narrow", file: { ...mountain, name: "An image file name long enough to run into the actions.png" }, width: 320 },
  { id: "rtl", file: { ...mountain, name: "صورة توضيحية من المشروع.png" }, direction: "rtl" },
] satisfies Scenario[];

export function imageFullscreenState(id: string): Scenario {
  return imageFullscreenStates.find((scenario) => scenario.id === id) ?? imageFullscreenStates[0];
}

export const imageFullscreenPreview = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
