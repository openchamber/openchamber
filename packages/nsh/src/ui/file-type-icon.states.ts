export type FileTypeIconAsset = "typescript" | "docker" | "markdown" | "bun" | "toml";

export type FileTypeIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  icon: { dark: FileTypeIconAsset | null; light: FileTypeIconAsset | `${FileTypeIconAsset}_light` | null };
  props: {
    filePath: string;
    extension?: string;
    class?: string;
  };
};

export const fileTypeIconStates: readonly FileTypeIconState[] = [
  { id: "file-type-icon-base", width: 320, direction: "ltr", icon: { dark: "typescript", light: "typescript" }, props: { filePath: "/workspace/openchamber/src/lib/example-module.ts" } },
  { id: "file-type-icon-file-name", width: 320, direction: "ltr", icon: { dark: "docker", light: "docker" }, props: { filePath: "/workspace/openchamber/Dockerfile" } },
  { id: "file-type-icon-extension", width: 320, direction: "ltr", icon: { dark: "markdown", light: "markdown" }, props: { filePath: "/workspace/openchamber/README", extension: "md" } },
  { id: "file-type-icon-light-variant", width: 320, direction: "ltr", icon: { dark: "bun", light: "bun_light" }, props: { filePath: "/workspace/openchamber/bun.lock" } },
  { id: "file-type-icon-fallback", width: 320, direction: "ltr", icon: { dark: null, light: null }, props: { filePath: "/workspace/openchamber/archive.unknownext" } },
  { id: "file-type-icon-folder", width: 320, direction: "ltr", icon: { dark: null, light: null }, props: { filePath: "/workspace/openchamber/src/components/" } },
  { id: "file-type-icon-sized", width: 320, direction: "ltr", icon: { dark: "toml", light: "toml_light" }, props: { filePath: "/workspace/openchamber/pyproject.toml", class: "size-5" } },
  { id: "file-type-icon-path-long", width: 320, direction: "ltr", icon: { dark: "typescript", light: "typescript" }, props: { filePath: "/workspace/openchamber/packages/ui/src/components/chat/message/parts/toolRow/a-module-name-that-runs-long-enough-to-wrap-or-truncate-in-a-narrow-frame.ts" } },
  { id: "file-type-icon-narrow", width: 160, direction: "ltr", icon: { dark: "typescript", light: "typescript" }, props: { filePath: "/workspace/openchamber/src/lib/example-module.ts" } },
  { id: "file-type-icon-rtl", width: 320, direction: "rtl", icon: { dark: "typescript", light: "typescript" }, props: { filePath: "/workspace/openchamber/src/lib/example-module.ts" } },
];
