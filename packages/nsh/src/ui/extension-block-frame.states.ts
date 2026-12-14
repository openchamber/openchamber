import type { ExtensionBlockFrameProps } from "./extension-block-frame";

export const EXTENSION_BLOCK_LOCALE = "uk";
export const EXTENSION_BLOCK_GRANT_FIXTURE = "extension-block-frame-fixture";
export const EXTENSION_BLOCK_RESIZED_HEIGHT = 72;
export const EXTENSION_BLOCK_LONG_ANSWER = "Перевірте результати за останній тиждень і порівняйте їх із попереднім звітом.";

export type ExtensionBlockFrameState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  pane: "ready" | "loading" | "missing" | "retry" | "throw";
  props: Pick<ExtensionBlockFrameProps, "block" | "args" | "complete" | "answered" | "nested">;
};

function state(
  name: string,
  pane: ExtensionBlockFrameState["pane"],
  options: { width?: number; direction?: "rtl"; height?: number; complete?: false; answered?: string; nested?: boolean } = {},
): ExtensionBlockFrameState {
  return {
    id: `extension-block-frame-${name}`,
    width: options.width ?? 420,
    direction: options.direction ?? "ltr",
    pane,
    props: {
      block: {
        guestId: `extension-block-frame-${pane}`,
        name: "FixtureChart",
        description: "",
        args: ["title"],
        entry: pane === "loading" ? "" : "block.html",
        height: options.height,
        answers: true,
      },
      args: { title: name },
      complete: options.complete ?? true,
      answered: options.answered ?? null,
      nested: options.nested,
    },
  };
}

export const extensionBlockFrameStates = [
  state("draft", "ready", { complete: false }),
  state("ready", "ready", { height: 56 }),
  state("answered", "ready", { height: 56, answered: EXTENSION_BLOCK_LONG_ANSWER }),
  state("loading", "loading", { height: 44 }),
  state("retry", "retry", { height: 56 }),
  state("narrow", "missing", { width: 168, height: 72 }),
  state("rtl", "throw", { direction: "rtl", height: 50, nested: true }),
  state("minimum", "ready", { height: 1, complete: false }),
  state("maximum", "ready", { height: 1_000, complete: false }),
];
