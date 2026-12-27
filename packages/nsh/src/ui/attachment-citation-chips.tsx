import { Text, View } from "nsh";
import type { JSX, PressEvent, ViewRef } from "nsh";

import { CHIP_TRAILING_PUNCTUATION } from "@/lib/messages/inlineMessageLinks";

import { FileTypeIcon } from "./file-type-icon";
import { FOCUS_FILL } from "./focus";

type InlineElement = Exclude<JSX.Element, string | number | boolean | null | undefined>;

export type InlineTextNode = string | InlineElement;

export type AttachmentCitationChipOptions = {
  attachmentCitationRanges?: readonly { start: number; end: number }[];
  onOpenAttachment?: (filename: string, event: PressEvent) => void;
  fontSize?: number;
};

export function AttachmentCitationChip(props: {
  id: string;
  filename: string;
  openable: boolean;
  fontSize: number;
  onOpenAttachment?: AttachmentCitationChipOptions["onOpenAttachment"];
  ref?: (node: ViewRef) => void;
}) {
  const labelSize = () => props.fontSize * 0.875;
  const iconSize = () => labelSize() * 1.1;
  const title = <Text>{props.filename}</Text>;

  return (
    <View
      ref={(node: ViewRef) => props.ref?.(node)}
      testID={props.id}
      role={props.openable ? "button" : undefined}
      accessibilityLabel={props.openable ? props.filename : undefined}
      focusable={props.openable}
      onPress={props.openable ? (event) => props.onOpenAttachment?.(props.filename, event) : undefined}
      copyText={props.filename}
      tooltip={title}
      class={`mx-px flex-row max-w-full items-center gap-1 whitespace-nowrap rounded-[7px] border border-oc-edge bg-background/50 px-1.5 text-foreground ${
        props.openable ? `cursor-pointer transition-colors hover:border-foreground/40 ${FOCUS_FILL}` : ""
      }`}
      style={{ height: labelSize() * 1.3, marginVertical: -labelSize() * 0.2, verticalAlign: "middle" }}
    >
      <FileTypeIcon filePath={props.filename} class={`h-[${iconSize()}px] w-[${iconSize()}px] shrink-0`} />
      <Text class="min-w-0 shrink truncate" style={{ fontSize: labelSize(), lineHeight: labelSize() * 1.5 }}>
        {props.filename}
      </Text>
    </View>
  );
}

export function withAttachmentChips(
  text: string,
  filenames: readonly string[],
  keyPrefix: string,
  isOpenable?: (filename: string) => boolean,
  options?: AttachmentCitationChipOptions,
): InlineTextNode[] {
  const ranges = options?.attachmentCitationRanges;
  if (filenames.length === 0 || !ranges?.length) return [text];

  const nodes: InlineTextNode[] = [];
  let cursor = 0;
  for (const { start, end } of ranges) {
    if (start > cursor) nodes.push(text.slice(cursor, start));
    const filename = text.slice(start + 1, end - 1).trim();
    nodes.push(() => (
      <AttachmentCitationChip
        id={`${keyPrefix}-${start}`}
        filename={filename}
        openable={isOpenable?.(filename) ?? false}
        fontSize={options?.fontSize ?? 16}
        onOpenAttachment={options?.onOpenAttachment}
      />
    ));
    cursor = end;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function isInlineElement(node: InlineTextNode): node is InlineElement {
  return !(Object(node) instanceof String);
}

export function glueChipPunctuation(nodes: readonly InlineTextNode[], _keyPrefix: string): InlineTextNode[] {
  return joinChipPunctuation(nodes, isInlineElement, (node, trailing) => () => (
    <Text class="whitespace-nowrap">{node}{trailing}</Text>
  ));
}

export function joinChipPunctuation<T>(
  nodes: readonly (string | T)[],
  isChip: (node: string | T) => node is T,
  wrap: (node: T, trailing: string, index: number) => T,
): (string | T)[] {
  const glued: (string | T)[] = [];
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    const next = nodes[index + 1];
    if (!isChip(node) || next === undefined || isChip(next)) {
      glued.push(node);
      continue;
    }
    const trailing = CHIP_TRAILING_PUNCTUATION.exec(next)?.[0];
    if (!trailing) {
      glued.push(node);
      continue;
    }
    glued.push(wrap(node, trailing, index));
    if (next.length > trailing.length) glued.push(next.slice(trailing.length));
    index++;
  }
  return glued;
}
