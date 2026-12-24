import { expect, test } from "nsh/test";

import { createComposerTailRule } from "../../src/chat/composer-tail-rule";
import type { ComposerTailInput } from "../../src/chat/composer-tail-rule";

const at = (height: number, more: Partial<ComposerTailInput> = {}): ComposerTailInput => ({ height, persistentHeight: 0, readOnly: false, working: false, settled: true, ...more });

test("typed lines overlap the chat's end until the composer is much taller", () => {
  const rule = createComposerTailRule();
  expect(rule.inset(at(128))).toBe(208);
  expect(rule.inset(at(180))).toBe(208);
  expect(rule.inset(at(300))).toBe(292);
});

test("rows above the composer lift the chat's end by their height, and give it back", () => {
  const rule = createComposerTailRule();
  rule.inset(at(128));
  expect(rule.inset(at(160, { persistentHeight: 32 }))).toBe(240);
  expect(rule.inset(at(208, { persistentHeight: 32 }))).toBe(240);
  expect(rule.inset(at(128))).toBe(208);
});

test("a read-only banner does not become the composer's resting height", () => {
  const rule = createComposerTailRule();
  expect(rule.inset(at(74, { readOnly: true }))).toBe(208);
  rule.inset(at(128));
  expect(rule.inset(at(70, { readOnly: true }))).toBe(208);
  expect(rule.inset(at(128))).toBe(208);
});

test("a send from a tall composer keeps the end still, then a composer still tall while working gets the whole gap", () => {
  const rule = createComposerTailRule();
  rule.inset(at(128));
  rule.inset(at(180));
  expect(rule.inset(at(180, { working: true }))).toBe(208);
  expect(rule.inset(at(128, { working: true }))).toBe(208);
  expect(rule.inset(at(180, { working: true }))).toBe(260);
  rule.settle();
  expect(rule.inset(at(200, { working: true }))).toBe(280);
});

test("a slot height reported before its rows does not lower the resting height", () => {
  const rule = createComposerTailRule();
  rule.inset(at(128));
  rule.inset(at(161, { persistentHeight: 33 }));
  rule.inset(at(128, { persistentHeight: 33, settled: false }));
  expect(rule.inset(at(128))).toBe(208);
});
