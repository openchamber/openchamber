import { cleanup, computed, Scroll, signal, Text, View, windowSize } from "nsh";
import type { Bounds, DimensionValue, KeyEvent, LengthValue, ScrollRef, TextStyle, ViewStyle } from "nsh";
import { Scrollbar } from "nsh/base";
import type { CSSProperties } from "react";

import type { CodeLine } from "@/components/chat/message/parts/VirtualizedCodeBlock";

import { ScrollableOverlay } from "./scrollable-overlay";

export type { CodeLine };

export type VirtualizedCodeBlockProps = {
  lines: CodeLine[];
  language: string;
  maxHeight?: string;
  showLineNumbers?: boolean;
  lineStyles?: (line: CodeLine) => CSSProperties | undefined;
  highlighted?: readonly (string | undefined)[] | null;
  syntaxVars?: Readonly<Record<string, string>>;
  testID?: string;
};

const VIRTUALIZE_THRESHOLD = 80;
const ROW_ESTIMATE = 20;
const OVERSCAN = 20;
const CODE_TYPE = "font-mono text-[12px] leading-[18px]";
const SCROLL_KEYS = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp", "Home", "End", "Space", " "];

function firstIndex(count: number, matches: (index: number) => boolean): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (matches(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

function viewportLimit(value: string, viewport: { height: number; width: number }) {
  const length = /^(\d+(?:\.\d+)?|\.\d+)(px|[dls]?vh|vw|rem)?$/.exec(value.trim());
  if (!length) return undefined;
  const amount = Number(length[1]);
  if (length[2]?.endsWith("vh")) return viewport.height * amount / 100;
  if (length[2] === "vw") return viewport.width * amount / 100;
  if (length[2] === "rem") return amount * 16;
  return amount;
}

function decodeTokenText(text: string) {
  return text.replace(/&(?:amp|lt|gt);/g, (entity) => entity === "&amp;" ? "&" : entity === "&lt;" ? "<" : ">");
}

function textRuns(html: string) {
  const spans = [...html.matchAll(/<span(?: style="([^"]*)")?>([^<]*)<\/span>/g)];
  if (spans.map(([span]) => span).join("") !== html) return undefined;
  return spans.map(([, css = "", text]) => ({
    text: decodeTokenText(text),
    color: /(?:^|;)color:var\((--md-(?:syntax|token)-[a-zA-Z]+)\)/.exec(css)?.[1],
    bold: css.includes("font-weight:bold"),
    italic: css.includes("font-style:italic"),
    underline: css.includes("text-decoration:underline"),
  }));
}

type CodeRun = NonNullable<ReturnType<typeof textRuns>>[number];

function syntaxClass(color: string | undefined) {
  if (color === "--md-syntax-inserted") return "text-status-success";
  if (color === "--md-syntax-deleted") return "text-status-error";
  if (!color) return "text-syntax-foreground";
  const name = color.replace(/^--md-(?:syntax|token)-/, "").replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  return `text-syntax-${name}`;
}

function runStyle(run: CodeRun | undefined, syntaxVars: VirtualizedCodeBlockProps["syntaxVars"]): TextStyle {
  const color = run?.color ?? "--md-syntax-foreground";
  return {
    color: syntaxVars?.[color],
    fontWeight: run?.bold ? 700 : 400,
    fontStyle: run?.italic ? "italic" : "normal",
    textDecorationLine: run?.underline ? "underline" : "none",
  };
}

type RowProps = {
  line: CodeLine;
  html: string | undefined;
  showLineNumbers: boolean;
  lineStyle?: CSSProperties;
  syntaxVars: VirtualizedCodeBlockProps["syntaxVars"];
  testID?: string;
  onCodeWidth: (width: number) => void;
};

function length(value: number | string | undefined): LengthValue | undefined {
  const parts = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|%)?$/.exec(String(value ?? "").trim());
  if (!parts) return undefined;
  const amount = Number(parts[1]);
  return parts[2] === "%" ? `${amount}%` : amount;
}

function dimension(value: number | string | undefined): DimensionValue | undefined {
  return value === "auto" ? value : length(value);
}

function rowStyle(style: CSSProperties | undefined): ViewStyle | undefined {
  if (!style) return undefined;
  const borderWidth = Number(String(style.borderWidth ?? "").replace(/px$/, "") || NaN);
  const opacity = String(style.opacity ?? "");
  const opacityValue = opacity.endsWith("%") ? Number(opacity.slice(0, -1)) / 100 : Number(opacity || NaN);
  return {
    backgroundColor: style.backgroundColor ?? (style.background === undefined ? undefined : String(style.background)),
    backgroundImage: style.backgroundImage,
    opacity: Number.isFinite(opacityValue) ? opacityValue : undefined,
    width: dimension(style.width),
    height: dimension(style.height),
    minHeight: length(style.minHeight),
    maxHeight: length(style.maxHeight),
    minWidth: length(style.minWidth),
    maxWidth: length(style.maxWidth),
    padding: length(style.padding),
    paddingStart: length(style.paddingInlineStart),
    paddingEnd: length(style.paddingInlineEnd),
    paddingTop: length(style.paddingTop),
    paddingBottom: length(style.paddingBottom),
    margin: dimension(style.margin),
    marginStart: dimension(style.marginInlineStart),
    marginEnd: dimension(style.marginInlineEnd),
    marginTop: dimension(style.marginTop),
    marginBottom: dimension(style.marginBottom),
    borderColor: style.borderColor,
    borderWidth: Number.isFinite(borderWidth) ? borderWidth : undefined,
  };
}

function Row(props: RowProps) {
  const parts = computed(() => {
    const html = props.html;
    return props.line.isInfo || html === undefined ? undefined : textRuns(html);
  });
  const first = () => parts()?.find((part) => part.text.trim());
  const number = () => props.line.isInfo ? undefined : props.line.lineNumber;
  const measure = ({ bounds }: { bounds: Bounds }) => props.onCodeWidth(bounds.size.width + (props.showLineNumbers ? 52 : 0));
  return (
    <View testID={props.testID} class={`w-full min-w-0 flex-row ${CODE_TYPE}`} style={rowStyle(props.lineStyle)}>
      {props.showLineNumbers ? (
        <View
          testID={props.testID ? `${props.testID}-number` : undefined}
          class="w-10 shrink-0 border-e border-interactive-border pe-3 me-3 -my-0.5 py-0.5"
          selectable={false}
        >
          {number() == null ? null : <Text class="select-none text-end text-syntax-line-number">{number()}</Text>}
        </View>
      ) : null}
      <View class="flex-1 min-w-0">
        {props.line.isInfo ? (
          props.line.text ? <Text class="whitespace-pre-wrap break-words text-muted-foreground italic">{props.line.text}</Text> : null
        ) : parts() ? (
          parts()?.length ? (
            <Text
              class={`self-start whitespace-pre ${syntaxClass(first()?.color)}`}
              style={{ ...runStyle(first(), props.syntaxVars), width: "max-content" }}
              onLayout={measure}
            >
              {parts()?.map((run) => (
                <Text class={syntaxClass(run.color)} style={runStyle(run, props.syntaxVars)}>{run.text}</Text>
              ))}
            </Text>
          ) : null
        ) : props.line.text ? (
          <Text
            class="self-start whitespace-pre text-syntax-foreground"
            style={{ color: props.lineStyle?.color, width: "max-content" }}
            onLayout={measure}
          >
            {props.line.text}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function VirtualizedCodeBlock(props: VirtualizedCodeBlockProps) {
  const virtual = () => props.lines.length > VIRTUALIZE_THRESHOLD;
  const limit = () => viewportLimit(props.maxHeight ?? "60vh", windowSize());
  const [offset, viewport, contentHeight] = [signal(0), signal(0), signal(0)];
  const viewportWidth = signal(0);
  const horizontal = signal<ScrollRef | undefined>(undefined);
  const horizontalOffset = signal(0);
  const measuredWidths = new Map<number, { line: CodeLine; width: number }>();
  const widthRevision = signal(0);
  const contentWidth = computed(() => {
    widthRevision();
    const lines = props.lines;
    let width = viewportWidth();
    for (const [index, measured] of measuredWidths) {
      if (lines[index] === measured.line) width = Math.max(width, measured.width);
    }
    return width;
  });
  const sizes = new Map<number, number>();
  const measurementRevision = signal(0);
  let scroll: ScrollRef | undefined;
  let pendingCorrection = 0;
  cleanup(() => { scroll = undefined; });
  const offsetOf = computed(() => {
    measurementRevision();
    const indexes = [...sizes.keys()].sort((a, b) => a - b);
    const corrections = [0];
    for (const index of indexes) {
      corrections.push(corrections[corrections.length - 1] + (sizes.get(index) ?? ROW_ESTIMATE) - ROW_ESTIMATE);
    }
    return (index: number) => index * ROW_ESTIMATE + corrections[firstIndex(indexes.length, (i) => indexes[i] >= index)];
  });
  const measureRow = (index: number, height: number) => {
    const change = height - (sizes.get(index) ?? ROW_ESTIMATE);
    if (height <= 0 || change === 0) return;
    if (offset() > 0 && offsetOf()(index) < offset() + pendingCorrection) {
      if (pendingCorrection === 0) {
        queueMicrotask(() => {
          const correction = pendingCorrection;
          pendingCorrection = 0;
          if (correction) scroll?.scrollTo({ y: Math.max(0, offset() + correction), animated: false });
        });
      }
      pendingCorrection += change;
    }
    if (height === ROW_ESTIMATE) sizes.delete(index);
    else sizes.set(index, height);
    measurementRevision.set(measurementRevision() + 1);
  };
  const blockHeight = () => Math.min(props.lines.length * ROW_ESTIMATE, limit() ?? Infinity);
  const range = computed(() => {
    const count = props.lines.length;
    if (!virtual()) return { start: 0, end: count };
    const position = offsetOf();
    const height = viewport() || blockHeight();
    const top = Math.min(offset(), Math.max(0, position(count) - height));
    const first = firstIndex(count, (i) => position(i + 1) > top);
    const end = firstIndex(count, (i) => position(i) >= top + height);
    return { start: Math.max(0, first - OVERSCAN), end: Math.min(count, end + OVERSCAN) };
  }, { equals: (a, b) => a?.start === b.start && a?.end === b.end });
  const scrollKeys = (event: KeyEvent) => {
    if (!scroll || event.modifiers.control || event.modifiers.platform || event.modifiers.alt) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const step = event.key === "ArrowLeft" ? -40 : 40;
      const x = Math.min(Math.max(0, horizontalOffset() + step), contentWidth() - viewportWidth());
      horizontal()?.scrollTo({ x, animated: false });
      return;
    }
    const page = Math.max(0, viewport() - 40);
    const steps = new Map([
      ["ArrowDown", offset() + 40], ["ArrowUp", offset() - 40],
      ["PageDown", offset() + page], ["PageUp", offset() - page],
      ["Home", 0], ["End", contentHeight()],
      [" ", offset() + (event.modifiers.shift ? -page : page)],
    ]);
    const next = steps.get(event.key === "Space" ? " " : event.key);
    if (next !== undefined) scroll.scrollTo({ y: Math.min(Math.max(0, next), Math.max(0, contentHeight() - viewport())), animated: false });
  };
  const renderRow = (index: number) => (
    <Row
      testID={props.testID ? `${props.testID}-row-${index}` : undefined}
      line={props.lines[index]}
      html={props.highlighted?.[index]}
      showLineNumbers={props.showLineNumbers ?? true}
      lineStyle={props.lineStyles?.(props.lines[index])}
      syntaxVars={props.syntaxVars}
      onCodeWidth={(width) => {
        const line = props.lines[index];
        const old = measuredWidths.get(index);
        if (old?.line === line && old.width === width) return;
        measuredWidths.set(index, { line, width });
        widthRevision.set(widthRevision() + 1);
      }}
    />
  );

  return (
    <View
      selectable
      focusable={contentHeight() > viewport() || contentWidth() > viewportWidth()}
      captureKeys={SCROLL_KEYS}
      onKeyDown={scrollKeys}
      onLayout={({ bounds }) => {
        viewport.set(bounds.size.height);
        viewportWidth.set(Math.max(0, bounds.size.width - 6));
      }}
      class="relative w-full min-w-0 flex-none"
    >
      <ScrollableOverlay
        frameTestID={props.testID}
        testID={props.testID ? `${props.testID}-viewport` : undefined}
        outerClass="min-w-0 bg-syntax-background"
        fillContainer={false}
        class={`min-w-0 ${CODE_TYPE} text-syntax-foreground ${virtual() ? `h-[${blockHeight()}px]` : limit() === undefined ? "" : `max-h-[${limit()}px]`}`}
        ref={(ref) => { scroll = ref; }}
        onScroll={(event) => offset.set(Math.max(0, event.offset.y))}
      >
        <Scroll
          horizontal
          scrollbar={false}
          class="w-full"
          ref={(ref) => horizontal.set(ref)}
          onScroll={(event) => horizontalOffset.set(event.offset.x)}
        >
          <View
            class="relative"
            style={{ width: contentWidth() || "100%", height: virtual() ? offsetOf()(props.lines.length) : undefined }}
            onLayout={({ bounds }) => contentHeight.set(bounds.size.height)}
          >
            <View
              class="relative min-w-0"
              style={{ width: viewportWidth() || "100%", height: virtual() ? offsetOf()(props.lines.length) : undefined }}
            >
              {Array.from({ length: range().end - range().start }, (_, position) => {
                const index = range().start + position;
                return virtual() ? (
                  <View
                    class="absolute start-0 top-0 w-full"
                    style={{ top: offsetOf()(index) }}
                    onLayout={({ bounds }) => measureRow(index, bounds.size.height)}
                  >
                    {renderRow(index)}
                  </View>
                ) : renderRow(index);
              })}
            </View>
          </View>
        </Scroll>
      </ScrollableOverlay>
      {contentWidth() > viewportWidth() ? (
        <Scrollbar
          scroll={horizontal()}
          axis="horizontal"
          mode="scrolling"
          motion={{ idle: 1000, exit: 200 }}
          minThumbLength={32}
          class="absolute bottom-0 start-2 end-3.5 h-2.5 py-[3px] hover:py-[2px]"
          thumbClass="h-full rounded-full bg-oc-scrollbar-thumb opacity-80 transition-colors hover:bg-oc-scrollbar-thumb-hover hover:opacity-100 active:bg-oc-scrollbar-thumb-hover active:opacity-100"
        />
      ) : null}
    </View>
  );
}
