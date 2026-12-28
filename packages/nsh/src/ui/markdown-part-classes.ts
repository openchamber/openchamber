import type { TextViewClasses } from "nsh/base";

import { cx } from "./class-names";
import { markdownClasses } from "./markdown-classes";

export function markdownPartClasses(variant: string, phone: boolean, folded: boolean): TextViewClasses {
  const base = markdownClasses(variant === "reasoning" ? "reasoning" : "assistant", phone);
  const classes: TextViewClasses = {
    ...base,
    root: cx(base.root, variant === "user" && "text-foreground"),
    orderedList: undefined,
    listItem: undefined,
    taskMarker: cx(base.taskMarker, "-ms-[1.5px]"),
    paragraph: undefined,
    outerSummary: base.outerSummary && "text-foreground/90",
    blockquote: cx("first:mt-[0.65rem]", base.blockquote),
    codeBlock: cx("first:mt-[0.65rem]", base.codeBlock),
    codeLink: "font-mono text-[12px] leading-[15px] text-markdown-inline-code underline underline-offset-2",
  };
  if (!folded) return classes;
  return { ...classes, codeBlock: undefined };
}
