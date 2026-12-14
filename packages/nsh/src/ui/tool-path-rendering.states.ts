export type ToolPathRenderingState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind: "git" | "animated";
  path: string;
  grow: boolean;
  animate: boolean;
  showFileIcons: boolean;
};

const LONG = "/workspace/openchamber/packages/ui/src/components/chat/message/parts/toolRow/toolPathRendering.tsx";

const state = (
  id: string,
  kind: "git" | "animated",
  path: string,
  extra: Partial<Omit<ToolPathRenderingState, "id" | "kind" | "path">> = {},
): ToolPathRenderingState => ({
  id,
  width: extra.width ?? 360,
  direction: extra.direction ?? "ltr",
  kind,
  path,
  grow: extra.grow ?? true,
  animate: extra.animate ?? false,
  showFileIcons: extra.showFileIcons ?? true,
});

export const toolPathRenderingStates: readonly ToolPathRenderingState[] = [
  state("tool-path-git-name", "git", "README.md"),
  state("tool-path-git-name-fixed", "git", "README.md", { grow: false }),
  state("tool-path-git-relative", "git", "src/lib/path-utils.ts"),
  state("tool-path-git-absolute", "git", "/workspace/openchamber/src/lib/path-utils.ts"),
  state("tool-path-git-long", "git", LONG),
  state("tool-path-git-fixed", "git", "src/lib/path-utils.ts", { grow: false }),
  state("tool-path-git-narrow", "git", LONG, { width: 160 }),
  state("tool-path-git-rtl", "git", "src/مستندات/ملاحظات.md", { direction: "rtl" }),
  state("tool-path-animated-name", "animated", "package.json"),
  state("tool-path-animated-relative", "animated", "src/lib/path-utils.ts"),
  state("tool-path-animated-absolute", "animated", "/workspace/openchamber/src/lib/path-utils.ts"),
  state("tool-path-animated-long", "animated", LONG),
  state("tool-path-animated-no-icon", "animated", "src/lib/path-utils.ts", { showFileIcons: false }),
  state("tool-path-animated-name-no-icon", "animated", "Makefile", { showFileIcons: false, grow: false }),
  state("tool-path-animated-generating", "animated", "src/index.css", { animate: true }),
  state("tool-path-animated-name-generating", "animated", "Dockerfile", { animate: true }),
  state("tool-path-animated-narrow", "animated", LONG, { width: 160 }),
  state("tool-path-animated-rtl", "animated", LONG, { direction: "rtl" }),
];
