import { host, platform, signal, Text, View } from "nsh";
import type { MarkdownUiBlockProps } from "../../src/ui/markdown-ui-block";

import { MarkdownUiBlock } from "../../src/ui/markdown-ui-block";
import { markdownUiBlockStates } from "../../src/ui/markdown-ui-block.states";
import { ReplyUiBlock } from "../../src/ui/reply-ui-block";
import { UiBlock } from "../../src/ui/ui-block";
import { probe } from "../probe";

const recordImage: NonNullable<MarkdownUiBlockProps["uiBlockComponent"]> = (props) => (
  <Text>{JSON.stringify([props.source, props.complete])}</Text>
);

const recordReply: NonNullable<MarkdownUiBlockProps["replyUiBlockComponent"]> = (props) => (
  <Text>{JSON.stringify([props.code, props.complete, props.reply, props.directory])}</Text>
);

export function MarkdownUiBlockFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.inspectProps === "true") {
    const imageReady = signal(false);
    host.on("markdown-ui-block:ready", () => imageReady.set(true));
    const image = markdownUiBlockStates.find(({ id }) => id === "markdown-ui-block-image-ready")!;
    const reply = markdownUiBlockStates.find(({ id }) => id === "markdown-ui-block-reply-ready")!;
    return (
      <View testID="fixture">
        <MarkdownUiBlock
          {...image.props}
          settledReply={reply.props.settledReply}
          uiBlockComponent={imageReady() ? recordImage : null}
          replyUiBlockComponent={recordReply}
        />
        <MarkdownUiBlock {...reply.props} uiBlockComponent={recordImage} replyUiBlockComponent={recordReply} />
        <MarkdownUiBlock code="partial" isIncomplete language="openui-lang" uiBlockComponent={recordImage} replyUiBlockComponent={recordReply} />
      </View>
    );
  }

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {markdownUiBlockStates.map(({ id, width, direction, rendererReady, props }) => (
        <View testID={id} style={{ width, direction }}>
          <MarkdownUiBlock
            {...props}
            uiBlockComponent={rendererReady ? UiBlock : null}
            replyUiBlockComponent={rendererReady ? ReplyUiBlock : null}
          />
        </View>
      ))}
    </View>
  );
}
