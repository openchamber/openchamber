import { describe, expect, test } from "nsh/test";

import { createCompletedMentions, createPastedIds, resolveTrigger, textChange } from "../../src/ui/composer/triggers";

describe("composer triggers", () => {
  test("a pick replaces the token up to the caret, and a command its whole line", () => {
    expect(resolveTrigger("look @rea", 9)).toEqual({ kind: "mention", query: "rea", start: 5, end: 9 });
    expect(resolveTrigger("look @readme", 8)).toEqual({ kind: "mention", query: "re", start: 5, end: 8 });
    expect(resolveTrigger("/comp", 2)).toEqual({ kind: "command", query: "comp", start: 0, end: 5 });
    expect(resolveTrigger("a@b", 3)).toBeNull();
    expect(resolveTrigger("run $sk", 7, { inputMode: "shell" })).toBeNull();
    expect(resolveTrigger("mail @bo", 8, { inputSource: "paste", insertedText: "mail @bo" })).toBeNull();
  });

  test("the caret tells which of several equal letters was typed", () => {
    expect(textChange("aa", "aaa", 1)).toEqual({ from: 0, to: 0, inserted: 1 });
    expect(textChange("look", "looks", 4)).toEqual({ from: 4, to: 4, inserted: 1 });
    expect(textChange("abb", "ab", 3)).toEqual({ from: 2, to: 3, inserted: 0 });
    expect(textChange("one two three", "one 2 three", 4)).toEqual({ from: 4, to: 7, inserted: 1 });
  });

  test("a picked mention stays picked while text changes around it, until an edit touches it", () => {
    const draft = "look @README.md ";
    const picked = () => {
      const mentions = createCompletedMentions();
      mentions.add(5, 15);
      return mentions;
    };
    const after = picked();
    after.change(textChange(draft, `${draft}and more`, draft.length));
    expect(after.isCompleted(5)).toBe(true);
    const before = picked();
    before.change(textChange(draft, `please ${draft}`, 0));
    expect(before.isCompleted(5)).toBe(false);
    expect(before.isCompleted(12)).toBe(true);
    const spaceDeleted = picked();
    spaceDeleted.change(textChange(draft, draft.slice(0, -1), draft.length));
    expect(spaceDeleted.isCompleted(5)).toBe(false);
  });

  test("a pasted id is followed where it landed, not where the same id stood before", () => {
    const id = "ses_retryfix01";
    const draft = `see ${id} and `;
    const pasted = () => {
      const ids = createPastedIds();
      ids.expect(id);
      return { ids, range: ids.change(`${draft}${id}`, textChange(draft, `${draft}${id}`, draft.length))! };
    };
    const moved = pasted();
    expect(moved.range.from).toBe(draft.length);
    moved.ids.change(`please ${draft}${id}`, textChange(`${draft}${id}`, `please ${draft}${id}`, 0));
    expect(moved.range.from).toBe(draft.length + 7);
    moved.ids.change(`please ${draft}${id} `, textChange(`please ${draft}${id}`, `please ${draft}${id} `, 7 + draft.length + id.length));
    expect(moved.ids.settle(moved.range)).toBe(true);
    const deleted = pasted();
    deleted.ids.change(draft, textChange(`${draft}${id}`, draft, draft.length));
    expect(deleted.ids.settle(deleted.range)).toBe(false);
  });
});
