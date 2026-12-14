import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { MarkdownPresentation } from "@/components/chat/markdown/MarkdownPresentationContext";
import type { MarkdownUiBlock as ReactMarkdownUiBlock } from "@/components/chat/markdown/MarkdownUiBlock";

type Reply = MarkdownPresentation["settledReply"];

type ImageRendererProps = { source: string; complete: boolean };
type ReplyRendererProps = { code: string; complete: boolean; reply: Reply; directory: string };

export type MarkdownUiBlockProps = Parameters<typeof ReactMarkdownUiBlock>[0] & {
  purpose?: MarkdownPresentation["purpose"];
  settledReply?: Reply;
  directory?: string;
  uiBlockComponent?: ((props: ImageRendererProps) => JSX.Element) | null;
  replyUiBlockComponent?: ((props: ReplyRendererProps) => JSX.Element) | null;
};

function Source(props: Pick<MarkdownUiBlockProps, "code">) {
  return (
    <View selectable class="w-full whitespace-nowrap" style={{ direction: "ltr" }}>
      {props.code !== "" ? (
        <Text class="font-mono text-[12px] leading-[23px] antialiased" style={{ writingDirection: "ltr", textAlign: "left" }}>
          {props.code}
        </Text>
      ) : null}
    </View>
  );
}

export function MarkdownUiBlock(props: MarkdownUiBlockProps) {
  return () => {
    if (props.purpose === "image") {
      const Renderer = props.uiBlockComponent;
      return Renderer ? <Renderer source={props.code} complete={!props.isIncomplete} /> : <Source code={props.code} />;
    }

    const Renderer = props.replyUiBlockComponent;
    return Renderer ? (
      <Renderer
        code={props.code}
        complete={!props.isIncomplete}
        reply={props.settledReply ?? null}
        directory={props.directory ?? ""}
      />
    ) : <Source code={props.code} />;
  };
}
