import { expect, test } from "bun:test";

import { namesEarlyStart } from "../../scripts/web-early.mjs";

const listed = (shell: boolean, sidebar: boolean) => `const SURFACES = {\n  settings: true,\n  sidebar: ${sidebar},\n  shell: ${shell},\n};\n`;
const PAGE = "<html><head></head><body></body></html>";

test("the page starts before the engine once its frame and sidebar are both on", () => {
  expect(namesEarlyStart(PAGE, listed(true, true))).toContain('<meta name="nsh-early" content="shell,sidebar" data-on>');
  expect(namesEarlyStart(PAGE, listed(true, false))).toBe(PAGE);
  expect(namesEarlyStart(PAGE, listed(false, true))).toBe(PAGE);
});

test("a surface list it cannot read stops the packaging", () => {
  expect(() => namesEarlyStart(PAGE, "const SURFACES = {};")).toThrow("no longer lists shell");
});
