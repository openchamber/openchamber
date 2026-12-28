import { View } from "nsh";
import type { Accessor } from "nsh";

import { uiBlockKey } from "@/components/chat/uiBlocks/answer";

import { MarkdownUiBlock } from "../ui/markdown-ui-block";
import type { ReplyUiBlockProps } from "../ui/reply-ui-block";
import { replyUiBlockRenderer } from "../ui/reply-ui-block-renderer";
import type { UiBlockAnswers } from "./ui-block-answers";

export type LiveUiBlocks = {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  messageOf: (partId: string) => string | undefined;
  revision: Accessor<number>;
  answers: UiBlockAnswers;
};

export function LiveUiBlock(props: { code: string; complete: boolean; partId: string; settled: boolean; blocks: LiveUiBlocks }) {
  const reply = () => {
    const sessionId = props.blocks.sessionId();
    const messageId = props.blocks.messageOf(props.partId);
    return props.settled && sessionId && messageId ? { sessionId, messageId } : null;
  };
  const renderer = () => {
    const Reply = replyUiBlockRenderer();
    if (!Reply) return null;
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
          sessionId={props.blocks.sessionId() ?? undefined}
          answered={answered() ?? null}
          marginClass="my-[0.65rem]"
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

export function ReplyBlocks(props: { programs: readonly string[]; partId: string; settled: boolean; blocks?: LiveUiBlocks }) {
  return (
    <View class="w-full gap-[10.4px]">
      <Each of={props.programs.map((code, index) => ({ code, index }))} key={(block) => block.index}>
        {(block) => (props.blocks ? (
          <View class="-my-[10.4px]">
            <LiveUiBlock code={block().code} complete partId={props.partId} settled={props.settled} blocks={props.blocks} />
          </View>
        ) : null)}
      </Each>
    </View>
  );
}
