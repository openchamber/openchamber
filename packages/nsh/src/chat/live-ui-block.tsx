import { signal } from "nsh";
import type { Accessor, JSX } from "nsh";

import { uiBlockKey } from "@/components/chat/uiBlocks/answer";

import { MarkdownUiBlock } from "../ui/markdown-ui-block";
import type { ReplyUiBlockProps } from "../ui/reply-ui-block";
import type { UiBlockAnswers } from "./ui-block-answers";

type ReplyRenderer = (props: ReplyUiBlockProps) => JSX.Element;

const loaded = signal<{ render: ReplyRenderer } | null>(null);
let pending: Promise<void> | undefined;

function loadReplyUiBlock() {
  pending ??= import("../ui/reply-ui-block")
    .then((module: { ReplyUiBlock: ReplyRenderer }) => loaded.set({ render: module.ReplyUiBlock }))
    .catch((error: Error) => {
      pending = undefined;
      console.warn("[chat] failed to load the UI block renderer:", error);
    });
}

export type LiveUiBlocks = {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  messageOf: (partId: string) => string | undefined;
  answers: UiBlockAnswers;
};

export function LiveUiBlock(props: { code: string; complete: boolean; partId: string; settled: boolean; blocks: LiveUiBlocks }) {
  loadReplyUiBlock();
  const reply = () => {
    const sessionId = props.blocks.sessionId();
    const messageId = props.blocks.messageOf(props.partId);
    return props.settled && sessionId && messageId ? { sessionId, messageId } : null;
  };
  const renderer = () => {
    const current = loaded();
    if (!current) return null;
    const Reply = current.render;
    const answers = props.blocks.answers;
    return (inner: { code: string; complete: boolean; reply: ReplyUiBlockProps["reply"]; directory: string }) => {
      // The native code node omits the final line break included by the React renderer.
      const block = () => uiBlockKey(`${inner.code}\n`);
      const answered = () => {
        const target = inner.reply;
        if (!target || !inner.directory) return null;
        const scope = { ...target, directory: inner.directory };
        const current = answers.answerOf({ ...scope, block: block() });
        // Recognize answers recorded by older native builds as well.
        return current === null ? answers.answerOf({ ...scope, block: uiBlockKey(inner.code) }) : current;
      };
      return (
        <Reply
          code={inner.code}
          block={block()}
          complete={inner.complete}
          reply={inner.reply}
          directory={inner.directory}
          answered={answered() ?? null}
          sendUiBlockReplyAnswer={answered() === undefined ? undefined : answers.send}
        />
      );
    };
  };
  return (
    <MarkdownUiBlock
      code={props.code}
      language="openui-lang"
      isIncomplete={!props.complete}
      settledReply={reply()}
      directory={props.blocks.directory() ?? ""}
      replyUiBlockComponent={renderer()}
    />
  );
}
