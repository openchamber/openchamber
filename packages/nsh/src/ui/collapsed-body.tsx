import { context, signal, Text, View, windowSize } from "nsh";
import type { Accessor, JSX, Modifiers } from "nsh";

import type { SimpleMarkdownRendererProps } from "@/components/chat/MarkdownRendererImpl";
import type { ReferenceLinks } from "@/components/references/referenceLinks";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { scaled } from "./root-size";

const MARKDOWN_CLASS = "[&_img]:max-w-full [&_img]:h-auto";
const MAX_BODY_HEIGHT_PX = 208;
const FADE_PX = 40;
const CLIP_EPSILON = 1;

export type ReferenceRepositoryLinks = SimpleMarkdownRendererProps["repositoryLinks"];
export type ReferenceMarkdown = {
  rewrite?: (markdown: string) => string;
  links?: ReferenceLinks;
  openLink?: (url: string, modifiers?: Modifiers) => void;
};
const NO_MARKDOWN: ReferenceMarkdown = {};
export const ReferenceMarkdownContext = context<Accessor<ReferenceMarkdown>>(() => NO_MARKDOWN);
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
  const around = ReferenceMarkdownContext();
  const shown = () => {
    const rewrite = props.rewrite ?? around().rewrite;
    return rewrite ? rewrite(props.content) : props.content;
  };
  return (
    <View testID={props.testID}>
      <SimpleMarkdownRenderer
        content={shown()}
        className={MARKDOWN_CLASS}
        enableFileReferences={false}
        allowRawHtml
        singleTilde
        repositoryLinks={props.repositoryLinks ?? around().links?.repository}
        emojiShortcodes={props.emojiShortcodes}
        directory={props.directory ?? around().links?.directory}
        hostsDiagramPreview
        onLinkPress={around().openLink}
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
  const cap = () => Math.min(scaled(MAX_BODY_HEIGHT_PX), windowSize().height * 0.6);
  const measure = (height: number) => {
    contentHeight.set(height);
    if (clipping()) overflowing.set(height > cap() + CLIP_EPSILON);
  };
  const clipStyle = () => {
    if (!clipping()) return undefined;
    if (!overflowing()) return { maxHeight: cap() };
    const height = Math.min(contentHeight(), cap());
    return { maxHeight: cap(), maskImage: `linear-gradient(to bottom, #000 ${Math.max(0, height - scaled(FADE_PX))}px, transparent ${height}px)` };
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
