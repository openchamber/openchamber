import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { isBareVideoUrl, markdownMediaFilename } from "@/components/chat/markdown/markdownVideo";

import { Icon } from "./icon";
import { MarkdownImage, MarkdownParagraph, MarkdownSource, MarkdownVideo } from "./markdown-media";
import type { MarkdownNode } from "./markdown-media";

type HastPropertyValue = MarkdownNode["properties"][string];

export type HastElement = MarkdownNode;

export type HastNode = MarkdownNode["children"][number];

type Element = HastElement;

export type MarkdownPresentationPurpose = "copy" | "image";

type NodeProps = {
  node?: Element;
  "data-oc-media-source"?: string;
  purpose?: MarkdownPresentationPurpose;
  testID?: string;
};

export type ExportSafeImageProps = NodeProps & { src?: string; alt?: string; title?: string; width?: number | string; height?: number | string };
export type ExportSafeVideoProps = NodeProps & { src?: string; title?: string };
export type ExportSafeSourceProps = NodeProps & { src?: string; srcSet?: string; media?: string; type?: string };
export type MarkdownBodyParagraphProps = NodeProps & { children?: JSX.Element };
export type MarkdownStrongProps = { node?: Element; children?: JSX.Element; testID?: string };
export type MarkdownListItemProps = { node?: Element; children?: JSX.Element; testID?: string };
export type MarkdownSummaryProps = { node?: Element; children?: JSX.Element; open?: boolean; onOpenChange?: (open: boolean) => void; testID?: string };

const MEDIA_LABEL = "text-markdown-prose";

function MediaLabel(props: { label: string; testID?: string }) {
  return (
    <Text testID={props.testID} class={MEDIA_LABEL}>
      {props.label}
    </Text>
  );
}

const textValue = (value: HastPropertyValue): string | undefined => (Object(value) instanceof String ? String(value) : undefined);

export function ExportSafeImage(props: ExportSafeImageProps) {
  return () => {
    if (!props.purpose) return <MarkdownImage {...props} />;
    const source = props["data-oc-media-source"] ?? props.src ?? "";
    return <MediaLabel testID={props.testID} label={props.alt || markdownMediaFilename(source)} />;
  };
}

export function ExportSafeVideo(props: ExportSafeVideoProps) {
  return () => {
    if (!props.purpose) return <MarkdownVideo {...props} />;
    const source = props["data-oc-media-source"] ?? props.src ?? "";
    return <MediaLabel testID={props.testID} label={props.title || markdownMediaFilename(source)} />;
  };
}

export function ExportSafeSource(props: ExportSafeSourceProps) {
  return () => (props.purpose ? null : <MarkdownSource {...props} />);
}

function Paragraph(props: { testID?: string; children?: JSX.Element }) {
  return (
    <View testID={props.testID} class="flex-row flex-wrap">
      {props.children}
    </View>
  );
}

const bareVideoLink = (node: Element | undefined): string | null => {
  const children = node?.children.filter((child: HastNode) => child.type !== "text" || child.value.trim());
  const only = children?.length === 1 ? children[0] : undefined;
  if (only?.type !== "element" || only.tagName !== "a") return null;
  const href = textValue(only.properties.href);
  const first = only.children[0];
  const label = only.children.length === 1 && first?.type === "text" ? first.value : "";
  return href !== undefined && href === label && isBareVideoUrl(href) ? href : null;
};

export function MarkdownBodyParagraph(props: MarkdownBodyParagraphProps) {
  return () => {
    if (props.purpose) {
      const href = bareVideoLink(props.node);
      if (href) {
        return (
          <Paragraph testID={props.testID}>
            <MediaLabel testID={props.testID ? `${props.testID}-media` : undefined} label={markdownMediaFilename(href)} />
          </Paragraph>
        );
      }
      return <Paragraph testID={props.testID}>{props.children}</Paragraph>;
    }
    const blockCode = props.node?.children.some((child: HastNode) => child.type === "element" && child.tagName === "code");
    if (blockCode) return <Paragraph testID={props.testID}>{props.children}</Paragraph>;
    return <MarkdownParagraph {...props} />;
  };
}

export function MarkdownStrong(props: MarkdownStrongProps) {
  return (
    <Text testID={props.testID} class="font-bold text-markdown-bold">
      {props.children}
    </Text>
  );
}

export function MarkdownListItem(props: MarkdownListItemProps) {
  return (
    <View testID={props.testID} class="min-w-0 flex-1">
      {props.children}
    </View>
  );
}

export function MarkdownSummary(props: MarkdownSummaryProps) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityState={{ expanded: props.open ?? false }}
      onPress={() => props.onOpenChange?.(!(props.open ?? false))}
      class="flex-row items-baseline gap-1.5 rounded py-1.5 font-medium"
    >
      <View
        testID={props.testID ? `${props.testID}-icon` : undefined}
        accessibilityElementsHidden
        class="mt-[0.25em] shrink-0 self-start"
        style={{ transform: props.open ? [{ rotate: "90deg" }] : undefined }}
      >
        <Icon name="arrow-right-s" class="size-3.5 rtl:-scale-x-100" />
      </View>
      <View class="min-w-0 flex-1">{props.children}</View>
    </View>
  );
}
