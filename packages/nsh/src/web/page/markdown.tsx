import type { JSX, Modifiers } from "nsh";
import type { TextViewClasses, TextViewProps } from "nsh/base";
import { MarkdownPages } from "openchamber-native";
import type { LinkIconsProps, PageMarkdown, PartTextProps } from "openchamber-native";

import { openUrl } from "../../host/open-url";
import { openPressedLink } from "../../state/app-link-confirmation";
import { t } from "../../lib/i18n";
import { CodeActions, ExpandTable, type CodeAction } from "../../ui/markdown-code-actions";
import { markdownPartClasses } from "../../ui/markdown-part-classes";
import { TextViewTableActions } from "../../ui/markdown-table-actions";
import type { PageElement, Value, Values } from "./dom";
import { fieldsOf, isHandler, isSettable } from "./guards";
import { followBlocks, followNotes, type DrawnNotes } from "./markdown/blocks";
import { eachCode, type Block, type Change, type Footnote } from "./markdown/document";
import { growLast } from "./markdown/growth";
import { dressCode } from "./markdown/inline";
import { defineTypedComponent } from "./markdown/page";
import { createSearch, type MarkStyle, type Marks } from "./markdown/search";
import { createTableMeasures, type TableMeasures } from "./markdown/table";
import { useTokenSheet } from "./markdown/token-sheet";
import { dropAll, lookOf, type Drawn, type MarkdownView } from "./markdown/view";
import type { PagePiece, PieceKit } from "./piece";
import type { PageProps, PageSeam } from "./seam";
import { paint } from "./style";

const REVEAL_MS = 400;
const VIEW_PROPS = new Set([
  "ref", "class", "markdown", "html", "document", "options", "extensions", "classes", "styles", "selectable", "links", "contextMenu", "codeBlockScrollbar",
  "codeBlockLanguageLabel", "tableScrollbar", "renderCustom", "renderCodeBlockAction", "codeBlockActions", "renderTableActions", "renderImage", "onLinkPress",
  "onImagePress", "onImageNear", "onCodeBlockAction", "tableCellWrap", "tableFill", "tableHeadingScale", "tableBlockCells", "deferTableActionsWhileStreaming",
  "search", "onSearchMatchLayout", "pressableCodes", "codeBlockLinks", "codeBlockHeader", "codeBlockLineNumbers", "codeBlockWrap", "codeBlockSlotLanguages",
  "onCodePress",
]);
const PART_PROPS = new Set([
  "ref", "class", "partId", "variant", "phone", "codeWrap", "codeCopyLabel", "codeCopiedLabel", "tableCellWrap", "tableExpand", "tableExpandWidth",
  "expandedTableKeys", "tableExpandLabel", "tableFitLabel", "searchTerms", "searchCurrent", "renderUiBlock", "renderDiff", "renderMermaid", "renderCodeBlockBeforeActions",
  "renderCodeBlockBelow", "codeBlockSlotLanguages", "pressableCodes", "sessionLinks", "referenceLinks", "skillNames", "pending", "folded", "clamped", "growingBlock", "growingHeight",
  "growingFeather", "renderLinkChip", "renderImage", "renderImageRow", "renderAlertTitle", "renderSummaryMarker", "onSelectionChange", "onCodeWrapChange", "onTableCellWrapChange",
  "onTableExpansionChange", "onSearchMatchLayout", "onLastBlockLayout", "onCodePress", "onLinkPress", "plainPressableCodes",
]);

type Layer = Pick<PieceKit, "element" | "prop" | "insert" | "spread" | "ref">;
type Reads = Pick<MarkdownView, "options"> & {
  classes(): TextViewClasses;
  styles?(): Values;
  marks(): Marks | null;
  onMatch(place: { top: number; height: number }): void;
  codes(): readonly string[];
  blockLinks(): void;
};

function markStyle(look: string | undefined): MarkStyle {
  if (!look) return "chat";
  return look.includes("bg-transparent") ? "quiet" : "find";
}

function give(ref: Value, own: Values): void {
  if (!isHandler(ref)) return;
  if (isSettable(ref)) ref.set(own);
  else ref(own);
}

function modifiersOf(event: Value): Modifiers {
  const { alt, altGraph, control, platform, shift } = fieldsOf(fieldsOf(event).modifiers);
  return { alt: alt === true, altGraph: altGraph === true, control: control === true, platform: platform === true, shift: shift === true };
}

const partsKey = (all: TextViewClasses, styles: Values): string => JSON.stringify([{ ...all, root: undefined, searchMatch: undefined, searchMatchCurrent: undefined }, styles]);

function createMarkdown(layer: Layer, seam: PageSeam, tables: TableMeasures) {
  const { reactive } = seam;
  const document = seam.root.ownerDocument;
  const window = document.defaultView;

  const open = (reads: Reads, props: PageProps, own: ReadonlySet<string>, base: () => string) => {
    const owner = reactive.getOwner();
    const root = layer.element("view");
    layer.spread(root, props, own);
    let looks = reactive.untracked(reads.classes);
    const stylesNow = () => reads.styles?.() ?? {};
    let styles = reactive.untracked(stylesNow);
    let looksKey = partsKey(looks, styles);
    let pressable = "";
    let known: Block[] = [];
    let notes: Footnote[] = [];
    let drawn: Drawn<Block>[] = [];
    let drawnNotes: DrawnNotes | undefined;
    const search = createSearch(seam, root);
    const view: MarkdownView = {
      seam, layer, tables,
      codes: new Set(),
      options: reads.options,
      look: (...parts) => lookOf(looks, parts),
      make(tag, base, ...parts) {
        const element = document.createElement(tag);
        const look = lookOf(looks, parts);
        const text = base && look ? `${base} ${look}` : base || look;
        if (text) element.className = text;
        for (const part of parts) if (styles[part]) paint(element, fieldsOf(styles[part]));
        return element;
      },
      press(element, act) {
        if (!element.$page) {
          if (!act) return;
          element.$page = { tag: "text", owner, handlers: new Map(), heard: new Set() };
        }
        layer.prop(element, "role", act && "link");
        layer.prop(element, "onPress", act && ((event: Value) => act(modifiersOf(event))));
      },
      slot(tag, base, render, made) {
        const element = document.createElement(tag);
        element.className = base;
        element.$page = { tag: "view", owner, handlers: new Map(), heard: new Set() };
        made?.(element);
        const on = reactive.signal(true);
        reactive.runWithOwner(owner, () => reactive.renderEffect(() => { if (on()) layer.insert(element, render); }));
        return { element, drop: () => on.set(false) };
      },
    };
    root.addEventListener("click", (event) => { if (event.target.closest("a[href]")) event.preventDefault(); });

    const found = reactive.signal(0);
    const draw = (from: number, blocks: readonly Block[]) => reactive.untracked(() => reactive.runWithOwner(owner, () => {
      followBlocks(view, root, drawn, blocks, undefined, from);
      drawnNotes = followNotes(view, root, drawnNotes, notes);
    }));
    const apply = (text: string, before?: (streaming: boolean) => void) => {
      if (!text) return;
      const change: Change = JSON.parse(text);
      before?.(change.streaming);
      const { from, blocks, footnotes } = change;
      if (!blocks.length && from === known.length && !footnotes) return;
      known = [...known.slice(0, from), ...blocks];
      if (footnotes) notes = footnotes;
      draw(from, blocks);
      found.set(reactive.untracked(found) + 1);
    };
    const redraw = () => {
      dropAll(drawn);
      drawnNotes = followNotes(view, root, drawnNotes, []);
      for (const { element } of drawn) element.remove();
      drawn = [];
      draw(0, known);
      found.set(reactive.untracked(found) + 1);
    };
    reactive.renderEffect(() => {
      const next = reads.classes();
      const facts = root.$page!;
      if (facts.base !== base()) {
        facts.base = base();
        facts.pressable = undefined;
        facts.class = undefined;
      }
      layer.prop(root, "class", `${next.root ?? ""} ${props.class ?? ""}`);
      const nextStyles = stylesNow();
      const key = partsKey(next, nextStyles);
      if (key === looksKey) return;
      looks = next;
      styles = nextStyles;
      looksKey = key;
      reactive.untracked(redraw);
    });
    reactive.renderEffect(() => {
      const next = reads.codes().join("\0");
      if (next === pressable) return;
      pressable = next;
      reactive.untracked(() => { for (const code of root.querySelectorAll("code[data-code]")) dressCode(view, code, code.getAttribute("data-code") ?? ""); });
    });
    reactive.renderEffect(() => {
      reads.blockLinks();
      reactive.untracked(() => { for (const code of view.codes) code.links(); });
    });
    reactive.renderEffect(() => {
      reads.options.code.wrap();
      reactive.untracked(() => { for (const code of view.codes) code.wrap(); });
    });
    let frame = 0;
    reactive.renderEffect(() => {
      found();
      const marks = reads.marks();
      search.show(marks);
      if (marks?.current == null) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const place = search.place();
        if (place && root.isConnected) reads.onMatch(place);
      });
    });
    reactive.cleanup(() => {
      cancelAnimationFrame(frame);
      search.clear();
      dropAll(drawn);
      dropAll(drawnNotes?.notes ?? []);
    });
    return { root, view, apply, blocks: () => known, notes: () => notes, drawn: () => drawn };
  };

  const nearness = (tell: (image: { key: string; src: string }) => void) => {
    let count = 0;
    let observer: InstanceType<typeof window.IntersectionObserver> | undefined;
    const keys = new Map<PageElement, { key: string; src: string }>();
    const watch = () => {
      const [first] = keys.keys();
      if (!first) return;
      observer ??= new window.IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          const image = keys.get(target);
          if (!isIntersecting || !image) continue;
          observer?.unobserve(target);
          keys.delete(target);
          tell(image);
        }
      }, { root: first.closest(".pg-s"), rootMargin: "100% 0px" });
      for (const element of keys.keys()) observer.observe(element);
    };
    reactive.cleanup(() => observer?.disconnect());
    return (element: PageElement, src: string) => {
      const key = `image:${count++}`;
      keys.set(element, { key, src });
      requestAnimationFrame(watch);
      return {
        key,
        drop() {
          observer?.unobserve(element);
          keys.delete(element);
        },
      };
    };
  };
  return { open, nearness };
}

type Markdown = ReturnType<typeof createMarkdown>;

function reader(seam: PageSeam): PageMarkdown {
  const made = MarkdownPages.document();
  seam.reactive.cleanup(() => made.dispose());
  return made;
}

function drawTextView(markdown: Markdown, layer: Layer, seam: PageSeam, props: TextViewProps, given: PageProps): Value {
  const { reactive } = seam;
  const source = reader(seam);
  const streaming = reactive.computed(() => props.options?.streaming === true);
  const actionIcon = (action: CodeAction): JSX.Element => props.renderCodeBlockAction?.(action);
  const { renderCustom, renderImage, renderTableActions, renderCodeBlockBeforeActions, renderCodeBlockBelow } = reactive.untracked(() => props);
  const drawn = markdown.open({
    classes: () => props.classes ?? {},
    styles: () => fieldsOf(given.styles),
    marks() {
      const { search } = props;
      return search ? { terms: search.terms, current: search.current ?? null, style: markStyle(props.classes?.searchMatch ?? undefined) } : null;
    },
    onMatch: (place) => props.onSearchMatchLayout?.(place),
    codes: () => props.pressableCodes ?? [],
    blockLinks: () => { void props.codeBlockLinks; },
    options: {
      streaming,
      pressable: (code) => props.pressableCodes?.includes(code) === true,
      pressCode: (code, modifiers) => props.onCodePress?.({ code, modifiers }),
      pressLink(url, modifiers) {
        props.onLinkPress?.({ url, modifiers });
        if (props.links === "open" && !url.startsWith("#")) void openUrl(url).catch(() => undefined);
      },
      links: (code) => props.codeBlockLinks?.find((entry) => entry.code === code)?.ranges ?? [],
      custom: renderCustom,
      image: renderImage,
      near: renderImage && markdown.nearness((image) => props.onImageNear?.(image)),
      code: {
        header: () => props.codeBlockHeader === true,
        numbers: () => props.codeBlockLineNumbers === true,
        wrap: () => props.codeBlockWrap === true,
        actions: (code) => () => (
          <CodeActions
            actions={props.codeBlockActions ?? []}
            class={props.classes?.codeBlockAction ?? ""}
            wrap={props.codeBlockWrap === true}
            code={code}
            icon={actionIcon}
            onAction={(id) => props.onCodeBlockAction?.({ id, code: { code: code() } })}
          />
        ),
        slotLanguages: () => props.codeBlockSlotLanguages ?? [],
        before: renderCodeBlockBeforeActions,
        below: renderCodeBlockBelow,
      },
      table: {
        wrap: () => props.tableCellWrap !== false,
        fill: () => props.tableFill === true,
        blockCells: () => props.tableBlockCells === true,
        headingScale: () => props.tableHeadingScale ?? 1,
        actions: renderTableActions,
      },
    },
  }, given, VIEW_PROPS, () => props.selectable === true ? "md md-on" : "md");
  reactive.renderEffect(() => layer.prop(drawn.root, "selectable", props.selectable === true));
  reactive.renderEffect(() => {
    const { markdown: text, document } = props;
    drawn.apply(text != null || !document
      ? source.read(text ?? "", props.options ?? {}, props.extensions ?? [])
      : source.show(document, streaming()));
  });
  const { ref } = reactive.untracked(() => given);
  if (ref) {
    const codes = (of: "inline" | "block") => {
      const found = new Set<string>();
      const see = (code: string) => { found.add(code); };
      const skip = () => {};
      eachCode([...drawn.blocks(), ...drawn.notes().flatMap((note) => note.children)], of === "inline" ? see : skip, of === "block" ? see : skip);
      return [...found];
    };
    const own = {
      node: layer.ref(drawn.root),
      selectedText: async () => "",
      inlineCodes: async () => codes("inline"),
      codeBlocks: async () => codes("block"),
    };
    reactive.untracked(() => give(ref, own));
  }
  return drawn.root;
}

function drawPartText(markdown: Markdown, layer: Layer, seam: PageSeam, props: PartTextProps, given: PageProps): Value {
  const { reactive } = seam;
  const source = reader(seam);
  const streaming = reactive.signal(false);
  const { renderUiBlock, renderDiff, renderMermaid, renderImage, renderImageRow, renderLinkChip, renderCodeBlockBeforeActions, renderCodeBlockBelow, variant = "assistant", phone = false } = reactive.untracked(() => props);
  const query = reactive.computed(() => ({
    partId: props.partId,
    variant,
    skillNames: props.skillNames ?? [],
    sessionLinks: props.sessionLinks ?? [],
    referenceLinks: props.referenceLinks ?? [],
    pending: props.pending ?? null,
    uiBlocks: renderUiBlock !== undefined,
    diffs: renderDiff !== undefined,
    mermaid: renderMermaid !== undefined,
    imageRows: renderImageRow !== undefined,
  }));
  const complete = (attributes?: Record<string, string>) => !attributes?.meta?.includes(":open");
  const numberOf = (attributes?: Record<string, string>) => Number(/^oc-ui-block:(\d+)/.exec(attributes?.meta ?? "")?.[1] ?? -1) + 1;
  const drawers = new Map([["diff", renderDiff], ["mermaid", renderMermaid]]);
  const actions = (): CodeAction[] => [
    { id: "wrap", label: t(props.codeWrap === false ? "markdownRenderer.code.actions.enableWrapTitle" : "markdownRenderer.code.actions.disableWrapTitle") },
    { id: "copy", label: props.codeCopyLabel, confirmedLabel: props.codeCopiedLabel },
  ];
  const drawn = markdown.open({
    classes() {
      const classes = markdownPartClasses(variant, phone, props.folded === true);
      return props.plainPressableCodes ? { ...classes, codeLink: classes.code } : classes;
    },
    marks: () => props.searchTerms?.length ? { terms: props.searchTerms, current: props.searchCurrent ?? null, style: "chat" } : null,
    onMatch: (place) => props.onSearchMatchLayout?.(place),
    codes: () => props.pressableCodes ?? [],
    blockLinks: () => {},
    options: {
      streaming,
      pressable: (code) => props.pressableCodes?.includes(code) === true,
      pressCode: (code, modifiers) => props.onCodePress?.({ code, modifiers }),
      pressLink(url, modifiers) {
        if (props.onLinkPress) props.onLinkPress({ url, modifiers });
        else if (!url.startsWith("#")) openPressedLink(url);
      },
      links: () => [],
      custom(node) {
        if (node.name === "link-chip") return renderLinkChip ? renderLinkChip({ href: node.attributes?.href ?? node.text ?? "" }) : node.text;
        const block = { get code() { return node.text ?? ""; }, get complete() { return complete(node.attributes); }, get number() { return numberOf(node.attributes); } };
        if (node.name === "oc-image-row") return renderImageRow?.(block);
        return (drawers.has(node.name) ? drawers.get(node.name) : renderUiBlock)?.(block);
      },
      image: renderImage,
      blockClass({ name, attributes }) {
        if (name !== "openui-lang") return "";
        const meta = attributes?.meta ?? "";
        return `md-ui${meta.includes(":first") ? " md-first" : ""}${meta.includes(":last") ? " md-last" : ""}`;
      },
      code: {
        header: () => props.folded !== true,
        numbers: () => props.folded !== true,
        wrap: () => props.codeWrap !== false,
        actions: (code) => () => (
          <CodeActions
            actions={actions()}
            class={phone ? "h-9 min-w-9" : ""}
            wrap={props.codeWrap !== false}
            code={code}
            onAction={(id) => { if (id === "wrap") props.onCodeWrapChange?.({ wrap: props.codeWrap === false }); }}
          />
        ),
        slotLanguages: () => props.codeBlockSlotLanguages ?? [],
        before: renderCodeBlockBeforeActions,
        below: renderCodeBlockBelow,
      },
      table: {
        wrap: () => props.tableCellWrap !== false,
        fill: () => false,
        blockCells: () => false,
        headingScale: () => 1,
        actions: (table) => <TextViewTableActions table={table} />,
        expansion: reactive.untracked(() => props.tableExpand) ? {
          width: () => props.tableExpandWidth ?? 0,
          expanded: (key) => props.expandedTableKeys?.includes(key) === true,
          toggle: (key, expanded) => props.onTableExpansionChange?.({ key, expanded }),
          button: (expanded, press) => () => (
            <ExpandTable expanded={expanded()} label={(expanded() ? props.tableFitLabel : props.tableExpandLabel) ?? ""} onPress={press} />
          ),
        } : undefined,
      },
    },
  }, given, PART_PROPS, () => props.folded !== true ? "md md-chat md-on" : `md md-chat md-on md-folded${props.clamped === true ? " md-clamped" : ""}`);
  const { root } = drawn;
  layer.prop(root, "selectable", true);
  layer.prop(root, "onSelectionChange", (event: Value) => {
    const { text, dragging, pageBounds } = fieldsOf(event);
    if (dragging === true) return;
    const { origin, size } = fieldsOf(pageBounds);
    const { x, y } = fieldsOf(origin);
    const { width, height } = fieldsOf(size);
    props.onSelectionChange?.({ text: String(text ?? ""), left: Number(x ?? 0), top: Number(y ?? 0), width: Number(width ?? 0), height: Number(height ?? 0) });
  });

  const growing = variant === "assistant" ? growLast(root, seam, props, drawn.drawn, streaming) : undefined;
  let revealed = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reveal = () => {
    clearTimeout(timer);
    timer = undefined;
    const text = source.readPart(query());
    if (!text) return;
    revealed = performance.now();
    drawn.apply(text, (live) => { if (streaming() !== live) streaming.set(live); });
    growing?.();
  };
  const follows = reactive.computed(() => props.partId);
  reactive.renderEffect(() => {
    const stop = MarkdownPages.watchPart(follows(), (live) => reactive.untracked(() => {
      if (streaming() !== live) streaming.set(live);
      const wait = live && variant !== "user" ? revealed + REVEAL_MS - performance.now() : 0;
      if (wait <= 0) reveal();
      else timer ??= setTimeout(() => reactive.untracked(reveal), wait);
    }));
    reactive.cleanup(() => {
      stop();
      clearTimeout(timer);
      timer = undefined;
    });
  });
  reactive.renderEffect(() => {
    query();
    reveal();
  });
  const { ref } = reactive.untracked(() => given);
  if (ref) layer.prop(root, "ref", ref);
  return root;
}

export const createMarkdownPiece: PagePiece = (layer) => {
  const { seam } = layer;
  let markdown: Markdown | undefined;
  const ready = () => {
    if (!markdown) {
      useTokenSheet(seam);
      markdown = createMarkdown(layer, seam, createTableMeasures({ seam }));
    }
    return markdown;
  };
  defineTypedComponent<TextViewProps>("TextView", (props, given) => drawTextView(ready(), layer, seam, props, given));
  defineTypedComponent<PartTextProps>("PartText", (props, given) => drawPartText(ready(), layer, seam, props, given));
  defineTypedComponent<LinkIconsProps>("LinkIcons", (props) => {
    const root = layer.element("view");
    layer.insert(root, () => props.children);
    return root;
  });
};
