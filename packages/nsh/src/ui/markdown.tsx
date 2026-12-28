import { cleanup, computed, keymap, Scroll, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Link, TextView } from "nsh/base";
import type { TextViewBlock, TextViewDocument, TextViewFootnote, TextViewInline, TextViewTable } from "nsh/base";

import { hasRightToLeftText } from "@/lib/i18n/textDirection";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { cx } from "./class-names";
import { scaled } from "./root-size";

export type MarkdownContentProps = {
  content: string;
  className?: string;
  parsedMarkdown?: TextViewDocument;
  testID?: string;
  onLinkPress?: (href: string) => void;
};

const BODY = "min-w-0 text-[14px] leading-[23px]";
const HEADINGS = ["text-[20px] leading-[26px]", "text-[18px] leading-[23.4px]", "text-[16px] leading-[20.8px]", "text-[14px] leading-[18.2px]"];
const MARKS = {
  strong: "font-semibold text-markdown-bold",
  emphasis: "italic text-markdown-italic",
  strikethrough: "line-through text-markdown-strikethrough",
  underline: "underline",
  highlight: "bg-muted",
  textStyle: "",
  superscript: "align-super text-sm",
  subscript: "align-sub text-sm",
  small: "text-sm",
} as const;
const CODE = "rounded-[6px] bg-markdown-inline-code-chip px-[0.35rem] font-mono text-[12px] leading-[12px] text-markdown-inline-code";
const PADDED = /(?:^|\s)p[ybt]?-/;
const REMOTE_IMAGE = /^https?:/i;
const LINK_WITH_SCHEME = /^[^/?#]*:/;
const REPORTABLE_LINK = /^(?:https?|mailto|irc|ircs|xmpp):/i;
const PARSE_OPTIONS = { math: false, alerts: false };

function parse(content: string): TextViewDocument {
  const decoded = content.includes("~") && content.includes("&") ? JSON.stringify(TextView.parse(content, PARSE_OPTIONS)) : "";
  let marker = "～";
  while (content.includes(marker) || decoded.includes(marker)) marker += "∼";
  const protectedSource = content.replace(/(\\*)(~+)/g, (original: string, escapes: string, tildes: string) => {
    const escaped = escapes.length % 2;
    return tildes.length - escaped === 1 ? `${escapes}${escaped ? "~" : ""}${marker}` : original;
  });
  const document = TextView.parse(protectedSource, PARSE_OPTIONS);
  if (protectedSource === content) return document;
  return JSON.parse(JSON.stringify(document).replaceAll(marker, "~"));
}

function canReportLink(href: string) {
  return !LINK_WITH_SCHEME.test(href) || REPORTABLE_LINK.test(href);
}

function visibleText(content: TextViewInline[]) {
  return TextView.plainText({ blocks: [{ type: "paragraph", content }] });
}

function proseDirection(content: TextViewInline[]) {
  const firstLetter = visibleText(content).match(/\p{L}/u)?.[0];
  if (firstLetter) return hasRightToLeftText(firstLetter) ? "rtl" : "ltr";
  return undefined;
}

function partID(parent: string | undefined, part: string | number) {
  return parent ? `${parent}-${part}` : undefined;
}

type RenderContext = { activate: (href: string) => void; quoted?: boolean };

function MarkdownLink(props: { node: Extract<TextViewInline, { type: "link" }>; id?: string; context: RenderContext }) {
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);

  const href = props.node.url;
  const children = inline(props.node.content, props.id, props.context);
  if (!canReportLink(href)) return children;
  return (
    <View onFocusIn={() => {
      release();
      unbind = keymap.bind("space", () => {}, { forFocus: true, when: "always", overFocused: true });
    }} onFocusOut={release} class="align-text-bottom">
      <Link testID={props.id} href={href} title={props.node.title} openWith="app"
        class="max-w-full self-start align-text-bottom text-markdown-link hover:text-markdown-link-hover"
        accessibilityLabel={visibleText(props.node.content)} onOpen={({ href }) => props.context.activate(href)}>
        <Text class="font-medium underline">{children}</Text>
      </Link>
    </View>
  );
}

function MarkdownImage({ image, id }: { image: Extract<TextViewInline, { type: "image" }>; id?: string }) {
  if (REMOTE_IMAGE.test(image.src)) return <Text testID={id} role="image" accessibilityLabel={image.alt}>{image.alt}</Text>;
  return (
    <View testID={id} class="flex-row">
      <View class="min-w-0 rounded bg-[#e5e7eb] px-3 py-1 dark:bg-[#364153]">
        <Text class="text-[14px] leading-[20px] text-[#4a5565] dark:text-[#99a1af]">{`[Image blocked: ${image.alt || "No description"}]`}</Text>
      </View>
    </View>
  );
}

function inline(content: TextViewInline[], id: string | undefined, context: RenderContext): JSX.Element {
  return content.map((node, index) => {
    switch (node.type) {
      case "text": return node.text;
      case "break": return "\n";
      case "code": return <Text class={CODE} style={{ direction: "ltr" }}>{node.code}</Text>;
      case "keyboard": return <Text class="font-mono">{node.text}</Text>;
      case "link": return <MarkdownLink node={node} id={partID(id, `link-${index}`)} context={context} />;
      case "image": return <MarkdownImage image={node} id={partID(id, `image-${index}`)} />;
      case "footnoteReference": {
        const label = formatNumberToLocaleString(node.index, "en", { useGrouping: false });
        const reference: Extract<TextViewInline, { type: "link" }> = {
          type: "link",
          url: `#user-content-fn-${encodeURIComponent(node.label.toLowerCase())}`,
          content: [{ type: "text", text: label }],
        };
        return <Text class="align-super text-sm">
          <MarkdownLink node={reference} id={partID(partID(id, index), "link-0")} context={context} />
        </Text>;
      }
      case "math": return node.tex;
      case "custom": return node.content ? inline(node.content, partID(id, index), context) : node.text;
      default: {
        const quoteMark = context.quoted && (node.type === "strong" || node.type === "emphasis");
        const className = quoteMark ? MARKS[node.type].split(" ")[0] : MARKS[node.type];
        return <Text class={className}>{inline(node.content, partID(id, index), context)}</Text>;
      }
    }
  });
}

function MarkdownTable({ table, id, context }: { table: TextViewTable; id?: string; context: RenderContext }) {
  const rows = table.head.length ? [table.head, ...(table.rows ?? [])] : (table.rows ?? []);
  const columns = Math.max(1, ...rows.map((row) => row.length));
  return (
    <Scroll testID={id} class="max-h-[300px] max-w-full self-start rounded-lg border border-border/80 bg-surface-elevated">
      <Scroll horizontal>
        <View role="table" class="grid self-start" style={{ gridTemplateColumns: `repeat(${columns}, max-content)` }}>
          {rows.map((row, rowIndex) => row.map(({ content, colspan }, columnIndex) => {
            const head = rowIndex === 0 && table.head.length > 0;
            const cellID = partID(id, `${rowIndex}-${columnIndex}`);
            const align = table.align?.[columnIndex];
            return (
              <View
                testID={cellID} role={head ? "columnheader" : "cell"}
                class={cx("justify-center px-4 py-2.5", rowIndex < rows.length - 1 && "border-b border-border/60",
                  columnIndex < row.length - 1 && "border-e border-border/60")}
                style={{ gridColumn: colspan ? `span ${colspan}` : undefined }}
              >
                <Text
                  class={cx(BODY, head ? "font-semibold text-foreground" : "text-foreground/90")}
                  style={{ direction: proseDirection(content), textAlign: align && align !== "none" ? align : (head ? "left" : "start") }}
                >
                  {inline(content, cellID, context)}
                </Text>
              </View>
            );
          }))}
        </View>
      </Scroll>
    </Scroll>
  );
}

function MarkdownCode({ block, id }: { block: Extract<TextViewBlock, { type: "codeBlock" }>; id?: string }) {
  const code = block.code.replace(/\n+$/, "");
  const numbered = !/\bnoLineNumbers\b/.test(block.meta ?? "");
  const start = Number(block.meta?.match(/startLine=(\d+)/)?.[1]) || 1;
  const numbers = numbered ? code.split("\n").map((_, index) =>
    formatNumberToLocaleString(index + start, "en", { useGrouping: false })).join("\n") : "";
  return (
    <View testID={id} class="w-full min-w-0 overflow-hidden rounded-[16px] border border-border/80 bg-surface-elevated text-surface-elevated-foreground"
      style={{ direction: "ltr" }}>
      <View class="min-h-8 justify-center border-b border-border/70 px-3">
        {block.language ? <Text testID={partID(id, "language")} class="font-mono text-[13px] leading-[17.3px] lowercase">{block.language}</Text> : null}
      </View>
      <Scroll testID={partID(id, "body")} class="max-h-[400px]">
        <Scroll horizontal>
          <View class="flex-row px-3 py-2.5">
            {numbered && (
              <Text accessibilityElementsHidden class="me-3 w-8 shrink-0 border-e border-border/50 pe-2 text-end font-mono text-[13px] leading-[17px] text-muted-foreground/50">
                {numbers}
              </Text>
            )}
            <Text testID={partID(id, "code")} class="shrink-0 whitespace-pre font-mono text-[12px] leading-[17px]">{code}</Text>
          </View>
        </Scroll>
      </Scroll>
    </View>
  );
}

function renderBlock(block: TextViewBlock, id: string | undefined, context: RenderContext): JSX.Element {
  switch (block.type) {
    case "heading":
    case "paragraph": {
      if (block.type === "paragraph" && block.content.length === 1 && block.content[0].type === "image") {
        return <MarkdownImage image={block.content[0]} id={id} />;
      }
      if (block.type === "paragraph" && block.content.length === 1 && block.content[0].type === "link") {
        return <View testID={id} class={BODY} style={{ direction: proseDirection(block.content) }}>
          {inline(block.content, id, context)}
        </View>;
      }
      const heading = block.type === "heading";
      return (
        <Text testID={id} role={heading ? "header" : undefined} accessibilityLevel={heading ? block.level : undefined}
          class={cx(BODY, heading ? `font-semibold text-foreground ${HEADINGS[Math.min(block.level - 1, 3)]}`
            : !context.quoted && "text-markdown-prose")}
          style={{ direction: proseDirection(block.content), textAlign: block.align ?? "start" }}>
          {inline(block.content, id, context)}
        </Text>
      );
    }
    case "blockquote":
      return <View testID={id} class="border-s-2 border-markdown-blockquote-border ps-[0.8rem] text-markdown-blockquote">
        {renderBlocks(block.children, id, { ...context, quoted: true })}
      </View>;
    case "codeBlock": return <MarkdownCode block={block} id={id} />;
    case "table": return <MarkdownTable table={block} id={id} context={context} />;
    case "rule": return <View testID={id} class="border-t border-border" />;
    case "list":
      return (
        <View testID={id} role="list">
          {block.items.map((item, index) => {
            const itemID = partID(id, index);
            const mark = block.ordered ? `${formatNumberToLocaleString((block.start ?? 1) + index, "en", { useGrouping: false })}.` : "•";
            return (
              <View testID={itemID} class={cx("flex-row", index > 0 && (block.loose ? "mt-[0.65rem]" : "mt-1"))}>
                {item.checked === undefined ? (
                  <Text accessibilityElementsHidden class={cx(BODY, "shrink-0 pe-2 text-end", block.ordered ? "min-w-7" : "w-5", !context.quoted && "text-markdown-prose")}>
                    {mark}
                  </Text>
                ) : (
                  <View testID={partID(itemID, "task")} role="checkbox" disabled
                    accessibilityState={{ disabled: true, checked: item.checked }}
                    class="me-[7px] mt-[0.29375rem] size-[13px] shrink-0 items-center justify-center rounded-[2px] border border-border bg-muted">
                    {item.checked && <Text accessibilityElementsHidden class="text-[11px] leading-[11px]">✓</Text>}
                  </View>
                )}
                <View class="min-w-0 flex-1">{renderBlocks(item.children, itemID, context, !block.loose)}</View>
              </View>
            );
          })}
        </View>
      );
    case "math": return <Text testID={id} class={BODY}>{block.tex}</Text>;
    case "details": return <MarkdownDisclosure block={block} id={id} context={context} />;
    case "custom": return block.children ? renderBlocks(block.children, id, context) : block.text;
  }
}

function MarkdownDisclosure({ block, id, context }: {
  block: Extract<TextViewBlock, { type: "details" }>;
  id?: string;
  context: RenderContext;
}) {
  const open = signal(block.open ?? false);
  return (
    <View testID={id}>
      <View testID={partID(id, "summary")} role="button" class="flex-row py-1.5"
        accessibilityLabel={visibleText(block.summary)} accessibilityState={{ expanded: open() }}
        onPress={() => open.set(!open())}>
        <Text accessibilityElementsHidden class={cx(BODY, "me-1")}>{open() ? "▾" : "▸"}</Text>
        <Text class={cx(BODY, "font-medium")}>{inline(block.summary, partID(id, "summary"), context)}</Text>
      </View>
      {open() ? <View class="pt-[0.65rem]">{renderBlocks(block.children, id, context)}</View> : null}
    </View>
  );
}

function renderBlocks(blocks: TextViewBlock[], id: string | undefined, context: RenderContext, tightList = false) {
  return blocks.map((block, index) =>
    <View class="min-w-0" style={{ marginTop: index === 0 || (tightList && block.type === "list") ? 0 : block.type === "heading" ? scaled(20) : scaled(10.4) }}>
      {renderBlock(block, tightList && block.type === "paragraph" ? undefined : partID(id, index), context)}
    </View>);
}

function footnoteBlocks({ children: blocks, index, label }: TextViewFootnote): TextViewBlock[] {
  const back: TextViewInline[] = [
    { type: "text", text: " " },
    { type: "link", url: `#user-content-fnref-${encodeURIComponent(label.toLowerCase())}`, content: [{ type: "text", text: "↩" }] },
  ];
  const mark: TextViewInline = { type: "text", text: `${formatNumberToLocaleString(index, "en", { useGrouping: false })}. ` };
  return blocks.map((block, position) => block.type !== "paragraph" ? block : {
    ...block,
    content: [
      ...(position === 0 ? [mark] : []),
      ...block.content,
      ...(position === blocks.length - 1 ? back : []),
    ],
  });
}

export function MarkdownContent(props: MarkdownContentProps) {
  const parsed = computed(() => props.parsedMarkdown ?? parse(props.content));
  const context = { activate: (href: string) => props.onLinkPress?.(href) };
  return (
    <View testID={props.testID} selectable class={cx("w-full", BODY, "break-words", props.className)}>
      <View class={cx("min-w-0", PADDED.test(props.className ?? "") && "py-[0.65rem]")}>
        {renderBlocks(parsed().blocks, props.testID, context)}
        {parsed().footnotes?.length ? (
          <View testID={partID(props.testID, parsed().blocks.length)} role="list" class="mt-[0.65rem]">
            {parsed().footnotes?.map((footnote, index) => (
              <View class="min-w-0">
                {renderBlocks(footnoteBlocks(footnote), partID(partID(props.testID, parsed().blocks.length), index), context)}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}
