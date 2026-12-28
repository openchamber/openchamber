import type { TextViewClasses, TextViewStyles } from "nsh/base";

import { inPage } from "../web/page/seam";
import { cx } from "./class-names";
import { chatText, rem } from "./root-size";

export type MarkdownVariant = "assistant" | "tool" | "reasoning";

const HEADING = "font-semibold text-foreground mt-[0.6rem] first:mt-0";

export const PROSE = {
  assistant: "text-[14px] leading-[23px]",
  tool: "text-[12.5px] leading-[20px]",
  reasoning: "text-[12.5px] leading-[20px]",
} satisfies Record<MarkdownVariant, string>;

export const PROSE_COLOR = {
  assistant: "text-markdown-prose",
  tool: "text-markdown-prose",
  reasoning: "text-surface-muted-foreground",
} satisfies Record<MarkdownVariant, string>;

const EMPHASIS_COLOR = {
  assistant: { strong: "text-markdown-bold", emphasis: "text-markdown-italic", strikethrough: "text-markdown-strikethrough", link: "text-markdown-link hover:text-markdown-link-hover", quote: "text-markdown-blockquote" },
  tool: { strong: "text-markdown-bold", emphasis: "text-markdown-italic", strikethrough: "text-markdown-strikethrough", link: "text-markdown-link hover:text-markdown-link-hover", quote: "text-markdown-blockquote" },
  reasoning: { strong: "text-surface-muted-foreground", emphasis: "text-surface-muted-foreground", strikethrough: "text-surface-muted-foreground", link: "text-surface-muted-foreground hover:text-surface-foreground", quote: "" },
} satisfies Record<MarkdownVariant, Record<"strong" | "emphasis" | "strikethrough" | "link" | "quote", string>>;

const CODE_BLOCK_TYPE = { desktop: "text-[12px] leading-[23px]", phone: "text-[14px] leading-[26px]" };

const HEADING_TYPE = ["text-[20px] leading-[26px]", "text-[18px] leading-[23.4px]", "text-[16px] leading-[20.8px]", "text-[0.875rem] leading-[18.2px]"] as const;
const PHONE_FILE_HEADING_TYPE = ["text-[22.8576px] leading-[29.7149px]", "text-[20.5712px] leading-[26.7426px]", "text-[18.2864px] leading-[23.7723px]", "text-[16px] leading-[20.8px]"] as const;

export const FIND_CLASSES = { searchMatch: "bg-status-warning/30 text-surface-foreground", searchMatchCurrent: "bg-status-warning/60 text-surface-foreground" };
export const QUIET_FIND_CLASSES = { searchMatch: "bg-transparent", searchMatchCurrent: "bg-transparent text-foreground" };

const CHAT_IMAGE_CLASSES = {
  listItem: "text-markdown-prose",
  listMarker: "text-markdown-prose",
  table: "my-0 w-fit max-w-full",
  tableGrid: "rounded-[8px] overflow-hidden border-border/60 bg-surface-elevated",
  tableHead: "bg-transparent",
  tableCell: "border-border/60 px-4 py-2.5 text-foreground/90",
  tableHeaderCell: "border-border/60 px-4 py-2.5 font-semibold text-foreground",
} satisfies TextViewClasses;

export const purposeClasses = (purpose?: string): TextViewClasses | undefined => (purpose === "image" ? CHAT_IMAGE_CLASSES : undefined);

export const HTML_IMAGE_CLASSES = {
  image: "align-middle",
  ownImage: "my-[10.4px] first:mt-0 last:mb-0",
  ownImageAfterHeading: "mt-[8px]",
  ownImageAfterOwnImage: "mt-0",
} satisfies TextViewClasses;

export const cardTableClasses = (classes: TextViewClasses): TextViewClasses => ({
  ...classes,
  table: cx(classes.table, "w-full"),
  tableGrid: "rounded-[8px] border-0 bg-transparent",
  tableCell: cx(classes.tableCell, "border-e-0"),
  tableFirstCell: "ps-0",
  tableLastCell: "pe-0",
});

const PHONE_PROSE = { ...PROSE, assistant: "text-[16px] leading-[26px]", tool: "text-[14px] leading-[23px]", reasoning: "text-[14px] leading-[23px]" };
const proseType = (variant: MarkdownVariant, phone: boolean) => (phone ? PHONE_PROSE : PROSE)[variant];

export const tableHeadingScale = (variant: MarkdownVariant, phone: boolean) => Number.parseFloat(proseType(variant, phone).slice("text-[".length)) / 14;

const PAGE_ORDERED_GUTTER = {
  desktop: { assistant: "ps-[0.5rem]", tool: "ps-[0.3125rem]", reasoning: "ps-[0.3125rem]" },
  phone: { assistant: "ps-[0.75rem]", tool: "ps-[0.5rem]", reasoning: "ps-[0.5rem]" },
} satisfies Record<"desktop" | "phone", Record<MarkdownVariant, string>>;

const FORMULA_LINE = {
  desktop: { assistant: "leading-[20.8px]", tool: "leading-[17.8px]", reasoning: "leading-[17.8px]" },
  phone: { assistant: "leading-[24.8px]", tool: "leading-[20.8px]", reasoning: "leading-[20.8px]" },
} satisfies Record<"desktop" | "phone", Record<MarkdownVariant, string>>;

const TASK_BOX = "size-[13px] rounded-[2px] border-foreground/19 bg-foreground/[0.04] dark:bg-foreground/15";

const LISTS_BY_LINE = {
  "leading-[20px]": { orderedListItem: "ps-[1.5625rem]", unorderedTaskText: "indent-[0.63px]", orderedTaskText: "-ms-[1.0859rem] ps-[13px]", listMarker: "pe-[0.2031rem]", taskMarker: "mt-[3.5px]" },
  "leading-[23px]": { orderedListItem: "ps-[1.75rem]", unorderedTaskText: "indent-[1.54px]", orderedTaskText: "-ms-[1.2163rem] ps-[13px]", listMarker: "pe-[0.2275rem]", taskMarker: "mt-[5px]" },
  "leading-[26px]": { orderedListItem: "ps-[2rem]", unorderedTaskText: "indent-[2.76px]", orderedTaskText: "-ms-[1.39rem] ps-[13px]", listMarker: "pe-[0.26rem]", taskMarker: "mt-[6.5px]" },
} satisfies Record<string, TextViewClasses>;

function listClasses(variant: MarkdownVariant, phone: boolean): TextViewClasses {
  if (inPage()) {
    return {
      orderedList: PAGE_ORDERED_GUTTER[phone ? "phone" : "desktop"][variant],
      listItem: cx("ps-[1.25rem]", PROSE_COLOR[variant]),
      listMarker: "text-current",
      taskMarker: `-ms-[1.25rem] ${TASK_BOX}`,
    };
  }
  const prose = proseType(variant, phone);
  const own = Object.entries(LISTS_BY_LINE).find(([line]) => prose.endsWith(line))?.[1] ?? LISTS_BY_LINE["leading-[23px]"];
  return {
    ...own,
    looseList: "gap-[0.65rem]",
    looseListItemContent: "gap-[0.65rem]",
    listItem: PROSE_COLOR[variant],
    unorderedListItem: "ps-[1.25rem]",
    listMarker: `${own.listMarker} text-current tabular-nums`,
    taskMarker: `absolute start-0 pe-0 ${own.taskMarker} ${TASK_BOX}`,
  };
}

const FILE_HEADING_SCALE = [1.4286, 1.2857, 1.1429, 1, 1, 1];

export function filePreviewStyles(text: number): TextViewStyles {
  const lineHeight = Math.round(text * 1.625);
  const body = { fontSize: text, lineHeight };
  const [heading1, heading2, heading3, heading4, heading5, heading6] = FILE_HEADING_SCALE.map((scale) => ({ fontSize: text * scale, lineHeight: text * scale * 1.3 }));
  const code = text - 2;
  const inlineCode = { fontSize: code, lineHeight: code * 1.25 };
  const styles = {
    root: body,
    heading1, heading2, heading3, heading4, heading5, heading6,
    orderedList: inPage() ? { paddingStart: text * 2 - 20 } : undefined,
    code: inlineCode,
    codeLink: inlineCode,
    codeBlockCode: { fontSize: code, lineHeight },
    tableCell: body,
    tableHeaderCell: body,
  };
  if (inPage()) return styles;
  const script = { fontSize: rem(0.875) };
  return {
    ...styles,
    superscript: script,
    subscript: script,
    footnoteReference: script,
    small: { fontSize: "1em" },
    keyboard: { fontSize: "1em" },
    footnotes: body,
    footnote: body,
    footnoteLabel: body,
  };
}

const fixed = (points: number) => `[${(points / rem(1)).toFixed(4)}rem]`;

function sizedLists(classes: TextViewClasses, text: number): TextViewClasses {
  return {
    ...classes,
    orderedListItem: cx(classes.orderedListItem, `ps-${fixed(text * 2)}`),
    orderedTaskText: cx(classes.orderedTaskText, `-ms-${fixed(text * 1.39)}`),
    listMarker: cx(classes.listMarker, `pe-${fixed(text * 0.26)}`),
    taskMarker: cx(classes.taskMarker, `mt-${fixed((Math.round(text * 1.625) - 13) / 2)}`),
  };
}

export function filePreviewClasses(classes: TextViewClasses, text: number): TextViewClasses {
  if (inPage()) return classes;
  return {
    ...sizedLists(classes, text),
    codeBlockLineNumber: cx(classes.codeBlockLineNumber, `text-${fixed(text - 2)} leading-${fixed(Math.round(text * 1.625))}`),
  };
}

export function chatTextClasses(classes: TextViewClasses, variant: MarkdownVariant): TextViewClasses {
  if (inPage()) return classes;
  const text = chatText(Number.parseFloat(PROSE[variant].slice("text-[".length)));
  const line = `leading-${fixed(Math.round(text * 1.625))}`;
  return {
    ...sizedLists(classes, text),
    root: cx(classes.root, line),
    tableCell: cx(classes.tableCell, line),
    tableHeaderCell: cx(classes.tableHeaderCell, line),
    unorderedTaskText: `indent-${fixed(Math.max(0, 13 + text * 0.61 - rem(1.25)))}`,
  };
}

export function markdownClasses(variant: MarkdownVariant, phone = false, linkClassName?: string, filePreview = false): TextViewClasses {
  const tight = variant !== "assistant";
  const paged = inPage();
  const codeType = phone ? CODE_BLOCK_TYPE.phone : CODE_BLOCK_TYPE.desktop;
  const color = EMPHASIS_COLOR[variant];
  const heading = variant === "reasoning" ? `${HEADING} text-surface-muted-foreground` : HEADING;
  const [h1, h2, h3, h4] = phone && filePreview ? PHONE_FILE_HEADING_TYPE : HEADING_TYPE;
  const prose = proseType(variant, phone);
  const toolCodeType = phone ? "text-[14px] leading-[17.5px]" : "text-[12.5px] leading-[15.625px]";
  const inlineCodeType = variant === "tool" || (paged && phone) ? toolCodeType : "text-[12px] leading-[15px]";
  const nestedStrong = variant === "reasoning" ? "font-semibold" : "font-black";
  const tableLine = prose.slice(prose.indexOf("leading-"));
  const tableColor = variant === "reasoning" ? PROSE_COLOR.reasoning : undefined;
  return {
    root: cx("min-w-0 w-full gap-[0.65rem]", prose, PROSE_COLOR[variant]),
    paragraph: tight ? "mb-0" : undefined,
    heading1: cx(heading, h1, "tracking-normal"),
    heading2: cx(heading, h2, "tracking-normal"),
    heading3: cx(heading, h3, "tracking-normal"),
    heading4: cx(heading, h4, "tracking-normal"),
    heading5: cx(heading, h4, "tracking-normal"),
    heading6: cx(heading, h4, "tracking-normal"),
    list: "gap-[0.25rem]",
    ...listClasses(variant, phone),
    taskMarkerChecked: "bg-foreground/10 dark:bg-foreground/45",
    taskCheckmark: "border-black/75",
    blockquote: cx("gap-[0.65rem] border-s-2 border-markdown-blockquote-border ps-[0.8rem]", color.quote),
    alert: cx("flex-col gap-[0.65rem] rounded-none border-0 border-s-2 bg-transparent ps-[0.8rem] pe-0 py-0", variant !== "reasoning" && "text-foreground"),
    alertIcon: "hidden",
    alertNote: "border-status-info",
    alertTip: "border-status-success",
    alertImportant: "border-status-info",
    alertWarning: "border-status-warning",
    alertCaution: "border-status-error",
    code: cx("rounded-[6px] bg-markdown-inline-code-chip px-[0.35rem] py-[0.1rem] font-mono text-markdown-inline-code", inlineCodeType),
    codeLink: cx("font-mono text-markdown-link underline hover:text-markdown-link-hover", inlineCodeType),
    codeBlock: "rounded-[16px] border border-border/80 bg-surface-elevated",
    codeBlockHeader: "h-8 border-b border-border/70 ps-3 pe-1.5",
    codeBlockAction: "rounded-[5px]",
    codeBlockLanguage: "font-mono text-[13px] leading-[17.33px] text-surface-foreground",
    codeBlockCode: cx("font-mono ps-3 pe-[calc(0.75rem+10px)] pointer-coarse:pe-3 py-2.5 text-foreground", codeType),
    codeBlockLineNumbers: "w-11",
    codeBlockLineNumber: cx("font-mono mt-2.5 pe-3 text-markdown-code-line-number", codeType),
    strong: cx(variant === "reasoning" ? "font-normal" : "font-bold", color.strong),
    blockquoteStrong: color.quote,
    headingStrong: nestedStrong,
    tableHeaderStrong: nestedStrong,
    emphasis: cx("italic", color.emphasis),
    strikethrough: cx("line-through", color.strikethrough),
    link: cx("no-underline", linkClassName ?? color.link),
    table: cx("w-fit max-w-full", phone && "mt-[0.5px]"),
    tableGrid: "rounded-[8px] border-border/80 bg-surface-elevated",
    tableHead: "bg-transparent",
    tableCell: cx("border-border/60 px-4 py-2.5 text-[0.875rem]", tableLine, tableColor ?? "text-foreground/90"),
    tableHeaderCell: cx("px-4 py-2.5 text-[0.875rem] font-semibold", tableLine, tableColor ?? "text-foreground"),
    mathBlock: paged ? undefined : FORMULA_LINE[phone ? "phone" : "desktop"][variant],
    rule: "my-6 first:mt-0 last:mb-0 border-markdown-hr",
    summary: "py-1.5 font-medium",
    outerSummary: paged && variant !== "reasoning" ? "text-foreground" : undefined,
    details: "min-w-0",
  };
}
