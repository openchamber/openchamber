import type { FilePathLabelProps } from "./file-path-label";

type FilePathLabelState = {
  id: string;
  width: number;
  direction?: "rtl";
  props: Pick<FilePathLabelProps, "path" | "title" | "className">;
  trailing?: boolean;
  localizedTitle?: boolean;
  visiblePath: string;
};

const sourcePath = "src/components/label.tsx";
const longPath = "packages/openchamber/src/workspace/documentation/notes.md";
const thresholdPath = "src/x.ts";
const longName = "a-very-long-filename-with-no-directory-prefix.ts";

export const filePathLabelStates: readonly FilePathLabelState[] = [
  { id: "file-path-label-base", width: 320, props: { path: sourcePath }, visiblePath: sourcePath },
  { id: "file-path-label-narrow", width: 112, props: { path: "src/nested/utilities/label.tsx" }, visiblePath: "label.tsx" },
  {
    id: "file-path-label-custom-title",
    width: 320,
    props: { path: longPath, className: "bg-muted text-muted-foreground" },
    localizedTitle: true,
    visiblePath: "notes.md",
  },
  { id: "file-path-label-blank-title", width: 320, props: { path: "README.md", title: "" }, visiblePath: "README.md" },
  {
    id: "file-path-label-trailing",
    width: 320,
    props: { path: sourcePath, title: null },
    trailing: true,
    visiblePath: sourcePath,
  },
  {
    id: "file-path-label-without-reserve",
    width: 80,
    props: { path: thresholdPath, className: "font-mono" },
    visiblePath: thresholdPath,
  },
  {
    id: "file-path-label-with-reserve",
    width: 80,
    props: { path: thresholdPath, className: "font-mono" },
    trailing: true,
    visiblePath: "x.ts",
  },
  {
    id: "file-path-label-bordered",
    width: 96,
    props: { path: thresholdPath, className: "border-x-[20px] border-muted font-mono" },
    visiblePath: "x.ts",
  },
  {
    id: "file-path-label-rtl",
    width: 320,
    direction: "rtl",
    props: { path: "src/المستندات/ملف.ts", title: null },
    trailing: true,
    visiblePath: "src/المستندات/ملف.ts",
  },
  {
    id: "file-path-label-windows",
    width: 120,
    props: { path: "C:\\workspace\\openchamber\\src\\index.ts\\" },
    visiblePath: "index.ts",
  },
  { id: "file-path-label-ellipsized", width: 104, props: { path: longName }, visiblePath: longName },
  { id: "file-path-label-root", width: 104, props: { path: "/" }, visiblePath: "/" },
  { id: "file-path-label-empty", width: 104, props: { path: "" }, visiblePath: "" },
  { id: "file-path-label-empty-trailing", width: 104, props: { path: "" }, trailing: true, visiblePath: "" },
];
