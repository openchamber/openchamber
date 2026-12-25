import { expect, test } from "bun:test";

import { classes } from "../../src/web/page/classes";

test("a later class overrides an earlier one for the same property", () => {
  expect(classes("p-2 px-4 p-1")).toBe("p-1");
  expect(classes("px-4 p-2 pl-1")).toBe("p-2 pl-1");
  expect(classes("text-sm text-foreground text-lg")).toBe("text-foreground text-lg");
  expect(classes("size-8 w-4")).toBe("size-8 w-4");
  expect(classes("w-4 h-4 size-8")).toBe("size-8");
});

test("variants and important classes stay apart", () => {
  expect(classes("bg-card hover:bg-muted bg-background")).toBe("hover:bg-muted bg-background");
  expect(classes("!p-1 p-2")).toBe("!p-1 p-2");
  expect(classes("max-[1025px]:pointer-coarse:text-[16px] text-[12px]")).toBe("max-[1025px]:pointer-coarse:text-[16px] text-[12px]");
});

test("a line's width, style and sides stay beside its color", () => {
  for (const text of ["focus-visible:ring-2 focus-visible:ring-ring", "border-dashed border-foreground", "border-transparent border-b-primary", "shadow-sm shadow-black", "ring-offset-2 ring-2 ring-ring"]) expect(classes(text)).toBe(text);
  expect(classes("border-b-primary border-transparent")).toBe("border-transparent");
});

test("a border's width and color do not override each other", () => {
  expect(classes("border border-edge border-2")).toBe("border-edge border-2");
});
