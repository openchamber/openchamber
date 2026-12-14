export type RenderFileToolbarPathState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  path: string;
  copied: boolean;
  pathLabelCopies: boolean;
  showsPathLabel: boolean;
};

const PATH = "packages/ui/src/components/views/files/view/renderFileToolbarPath.tsx";

export const renderFileToolbarPathStates: readonly RenderFileToolbarPathState[] = [
  { id: "render-file-toolbar-path-copies", width: 480, direction: "ltr", path: PATH, copied: false, pathLabelCopies: true, showsPathLabel: true },
  { id: "render-file-toolbar-path-copied", width: 480, direction: "ltr", path: PATH, copied: true, pathLabelCopies: true, showsPathLabel: true },
  { id: "render-file-toolbar-path-plain", width: 480, direction: "ltr", path: PATH, copied: false, pathLabelCopies: false, showsPathLabel: true },
  { id: "render-file-toolbar-path-hidden", width: 480, direction: "ltr", path: PATH, copied: false, pathLabelCopies: true, showsPathLabel: false },
  { id: "render-file-toolbar-path-narrow", width: 180, direction: "ltr", path: PATH, copied: false, pathLabelCopies: true, showsPathLabel: true },
  { id: "render-file-toolbar-path-rtl", width: 480, direction: "rtl", path: "docs/نسخة/README.md", copied: false, pathLabelCopies: true, showsPathLabel: true },
];

export const RENDER_FILE_TOOLBAR_COPY_LABEL = "Copy file path";
