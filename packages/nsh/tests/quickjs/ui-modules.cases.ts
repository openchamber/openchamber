import {
  getDisambiguatingFolders,
  getRelativeFilePath,
  isFilePathWithinDirectory,
  normalizeFilePath,
  toAbsoluteFilePath,
} from "../../../ui/src/lib/path-utils";
import { contrastRatio, mixColor, readableText, toHexColor, withOpacity } from "../../../ui/src/lib/theme/color";
import { markdownToPlainText } from "../../../ui/src/lib/markdownText";
import { getProviderModelDisplayName, humanizeModelId } from "../../../ui/src/lib/modelDisplay";

const markdown = [
  "# Heading",
  "",
  "Some **bold** text, `code`, a [link](https://example.com) and ~~strike~~.",
  "",
  "```ts",
  "const x = 1;",
  "```",
  "",
  "- item one",
  "- item *two*",
  "",
  "> quoted",
  "",
  "| a | b |",
  "|---|---|",
  "| 1 | 2 |",
].join("\n");

export function cases(): Record<string, unknown> {
  return {
    normalize: [normalizeFilePath("/a//b/./c/../d/"), normalizeFilePath("C:\\Users\\x\\file.txt", { windows: true } as never)],
    absolute: toAbsoluteFilePath("/repo/src", "../lib/a.ts"),
    within: [isFilePathWithinDirectory("/repo/src/a.ts", "/repo"), isFilePathWithinDirectory("/repox/a.ts", "/repo")],
    relative: getRelativeFilePath("/repo/src/lib/a.ts", "/repo"),
    folders: [...getDisambiguatingFolders(["/a/x/index.ts", "/b/x/index.ts", "/c/y/main.ts"]).entries()],
    contrast: contrastRatio("#1f2328", "#ffffff"),
    readable: readableText("#888888", "#f6f8fa"),
    hex: [toHexColor("rgb(255, 128, 0)"), toHexColor("#abc"), toHexColor("hsl(210 40% 50%)")],
    mix: mixColor("#ff0000", "#0000ff", 0.25),
    opacity: withOpacity("#336699", 0.5),
    plain: markdownToPlainText(markdown),
    plainDrop: markdownToPlainText(markdown, { fences: "drop" }),
    models: [
      humanizeModelId("anthropic/claude-sonnet-4-5-20250929"),
      humanizeModelId("deepseek-v4.1-flash"),
      humanizeModelId("gpt-5.1-codex:thinking"),
      getProviderModelDisplayName({ name: "" } as never, "opencode-go/deepseek-v4.1-flash" as never),
    ],
  };
}

/** Runs `markdownToPlainText` over a 4000-character reply `count` times; milliseconds. */
export function markdownCost(count: number): number {
  const reply = (markdown + "\n\n").repeat(Math.ceil(4000 / markdown.length)).slice(0, 4000);
  const started = Date.now();
  let length = 0;
  for (let i = 0; i < count; i += 1) length += markdownToPlainText(reply).length;
  if (length < 0) throw new Error("unreachable");
  return Date.now() - started;
}
