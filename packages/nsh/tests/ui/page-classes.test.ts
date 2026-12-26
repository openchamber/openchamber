import { expect, test } from "bun:test";

import cases from "./page-classes.cases.json";
import { interfaceTheme } from "../../src/app/interface-scale";
import { classes } from "../../src/web/page/classes";
import { filled } from "../../src/web/page/filled";
import utilities from "../../src/web/page/utilities.generated.json";
import { sized } from "../../src/web/page/sized";

const place = new Map(cases.drawn.map((word, i) => [word, i]));

test("merging keeps what the engine draws, in the order of the stylesheet (page_classes.rs asks the engine about the same cases)", () => {
  for (const [text, merged] of cases.merged) {
    expect(classes(text!).split(" ").sort((a, b) => place.get(a)! - place.get(b)!).join(" ")).toBe(merged!);
  }
});

test("a later class overrides an earlier one for the same property", () => {
  expect(classes("p-2 px-4 p-1")).toBe("p-1");
  expect(classes("px-4 p-2 pl-1")).toBe("p-2 pl-1");
  expect(classes("text-sm text-foreground text-lg")).toBe("text-foreground text-lg");
  expect(classes("size-8 w-4")).toBe("size-8 w-4");
  expect(classes("w-4 h-4 size-8")).toBe("size-8");
});

test("a logical side and a single corner win over the whole in any order", () => {
  expect(classes("ps-3 p-2")).toBe("ps-3 p-2");
  expect(classes("rounded-tl-sm rounded-lg")).toBe("rounded-tl-sm rounded-lg");
});

test("a size keeps its line height when only the size is replaced", () => {
  expect(classes("text-sm text-[13px]")).toBe("text-sm text-[13px]");
  expect(classes("text-sm leading-4 text-[13px]")).toBe("leading-4 text-[13px]");
});

test("a direction set before `flex` stays", () => {
  expect(classes("flex-col flex")).toBe("flex-col flex");
});

test("variants and important classes stay apart", () => {
  expect(classes("bg-card hover:bg-muted bg-background")).toBe("hover:bg-muted bg-background");
  expect(classes("hover:dark:p-1 dark:hover:p-2")).toBe("dark:hover:p-2");
  expect(classes("!p-1 p-2")).toBe("!p-1 p-2");
  expect(classes("max-[1025px]:pointer-coarse:text-[16px] text-[12px]")).toBe("max-[1025px]:pointer-coarse:text-[16px] text-[12px]");
});

test("a line's width, style and sides stay beside its color", () => {
  for (const text of ["focus-visible:ring-2 focus-visible:ring-ring", "border-dashed border-foreground", "border-transparent border-b-primary", "shadow-sm shadow-black", "ring-offset-2 ring-2 ring-ring"]) expect(classes(text)).toBe(text);
  expect(classes("border-b-primary border-transparent")).toBe("border-transparent");
  expect(classes("border border-edge border-2")).toBe("border-edge border-2");
});

test("a value known only at run time goes into the rule of its utility", () => {
  expect(filled("flex h-[123.5px] pointer-coarse:h-[44px]")).toEqual({
    text: "flex h-[] pointer-coarse:h-[]",
    holes: [{ key: utilities.filled["h-[]"], value: "123.5px" }, { key: utilities.filled["pointer-coarse:h-[]"], value: "44px" }],
  });
  expect(filled("ps-[calc(1rem_+_3px)] text-[color:var(--pr-open)] bg-pr-open/14").holes.map(({ value }) => value)).toEqual([
    "calc(1rem + 3px)", "var(--p-pr-open,var(--pr-open))", "var(--p-pr-open,var(--pr-open))",
  ]);
});

test("a value with a rule of its own keeps it", () => {
  const own = `flex ${utilities.fixed.find((word) => word.startsWith("h-["))!}`;
  expect(filled(own)).toEqual({ text: own, holes: [] });
});

test("the stylesheet follows the interface size and weight", () => {
  const css = ".a{padding:1rem;font-size:12px;line-height:17px;border-width:1px}@media (width>=40rem){.b{font-weight:400;line-height:19px}}";
  expect(sized(css, null)).toBe(css);
  expect(sized(css, interfaceTheme(150, "strong"))).toBe(".a{padding:24px;font-size:18px;line-height:26px;border-width:1px}@media (width>=40rem){.b{font-weight:500;line-height:28.5px}}");
});
