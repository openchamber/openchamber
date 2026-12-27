import { signal } from "nsh";
import type { JSX } from "nsh";

import type { ReplyUiBlockProps } from "./reply-ui-block";

type ReplyRenderer = (props: ReplyUiBlockProps) => JSX.Element;

const loaded = signal<{ render: ReplyRenderer } | null>(null);
let pending: Promise<void> | undefined;

export function loadReplyUiBlockRenderer(): void {
  pending ??= import("./reply-ui-block")
    .then((module: { ReplyUiBlock: ReplyRenderer }) => loaded.set({ render: module.ReplyUiBlock }))
    .catch((error: Error) => {
      pending = undefined;
      console.warn("[chat] failed to load the UI block renderer:", error);
    });
}

export function replyUiBlockRenderer(): ReplyRenderer | null {
  loadReplyUiBlockRenderer();
  return loaded()?.render ?? null;
}
