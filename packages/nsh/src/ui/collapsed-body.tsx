import { signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import type { SimpleMarkdownRendererProps } from "@/components/chat/MarkdownRendererImpl";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { SimpleMarkdownRenderer } from "./markdown-renderer";

const MARKDOWN_CLASS = "[&_img]:max-w-full [&_img]:h-auto";
const MAX_BODY_HEIGHT_PX = 208;
const FADE_PX = 40;
const CLIP_EPSILON = 1;

export type ReferenceRepositoryLinks = SimpleMarkdownRendererProps["repositoryLinks"];
export type ReferenceEmojiShortcodes = SimpleMarkdownRendererProps["emojiShortcodes"];

export type ReferenceBodyProps = {
  content: string;
  rewrite?: (content: string) => string;
  repositoryLinks?: ReferenceRepositoryLinks;
  directory?: SimpleMarkdownRendererProps["directory"];
  emojiShortcodes?: ReferenceEmojiShortcodes;
  testID?: string;
};

export function ReferenceBody(props: ReferenceBodyProps) {
  const shown = () => (props.rewrite ? props.rewrite(props.content) : props.content);
  return (
    <View testID={props.testID}>
      <SimpleMarkdownRenderer
        content={shown()}
        className={MARKDOWN_CLASS}
        enableFileReferences={false}
        allowRawHtml
        singleTilde
        repositoryLinks={props.repositoryLinks}
        emojiShortcodes={props.emojiShortcodes}
        directory={props.directory}
        hostsDiagramPreview
      />
    </View>
  );
}

export type CollapsedBodyProps = {
  collapsed: boolean;
  children?: JSX.Element;
  testID?: string;
};

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

export function CollapsedBody(props: CollapsedBodyProps) {
  const expanded = signal(false);
  const overflowing = signal(true);
  const contentHeight = signal(0);
  const clipping = () => props.collapsed && !expanded();
  const cap = () => Math.min(MAX_BODY_HEIGHT_PX, windowSize().height * 0.6);
  const measure = (height: number) => {
    contentHeight.set(height);
    if (clipping()) overflowing.set(height > cap() + CLIP_EPSILON);
  };
  const clipStyle = () => {
    if (!clipping()) return undefined;
    if (!overflowing()) return { maxHeight: cap() };
    const height = Math.min(contentHeight(), cap());
    return { maxHeight: cap(), maskImage: `linear-gradient(to bottom, #000 ${Math.max(0, height - FADE_PX)}px, transparent ${height}px)` };
  };

  const control = (expand: boolean) => (
    <Button
      testID={sub(props.testID, expand ? "expand" : "collapse")}
      variant="ghost"
      size="sm"
      class="-ms-1.5 mt-1 min-h-9 gap-1 self-start"
      onPress={() => expanded.set(expand)}
    >
      <Icon name={expand ? "arrow-down-s" : "arrow-up-s"} class="size-3.5" />
      <Text>{t(expand ? "references.picker.preview.expand" : "references.picker.preview.collapse")}</Text>
    </Button>
  );

  return props.collapsed ? (
    <>
      <View
        testID={sub(props.testID, "clip")}
        class={clipping() ? "overflow-hidden" : undefined}
        style={clipStyle()}
      >
        <View testID={sub(props.testID, "content")} onLayout={({ bounds }) => measure(bounds.size.height)}>
          {props.children}
        </View>
      </View>
      {overflowing() ? control(!expanded()) : null}
    </>
  ) : (
    <>{props.children}</>
  );
}
