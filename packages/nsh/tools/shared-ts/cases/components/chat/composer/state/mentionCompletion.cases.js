import { describe, expect, test } from "bun:test";
import { MentionCompletionState } from "@/components/chat/composer/state/mentionCompletion";
const change = (from, to, length) => ({
  iterChangedRanges(f) {
    f(from, to, from, from + length);
  },
  mapPos(pos, assoc = -1) {
    if (pos < from)
      return pos;
    if (pos > to)
      return pos + length - (to - from);
    return assoc < 0 ? from : from + length;
  }
});
const probe = (state, max) => {
  const out = [];
  for (let i = -1;i <= max; i += 1)
    if (state.isCompleted(i))
      out.push(i);
  return out;
};

describe("MentionCompletionState", () => {
  test("empty state", () => {
    const state = new MentionCompletionState;
    expect(probe(state, 10));
  });
  test("completing a mention records it", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(0, 0, 6), true);
    expect(probe(state, 10));
  });
  test("plain edit does not record", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(0, 0, 6), false);
    expect(probe(state, 10));
  });
  test("insert before shifts the mention", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(2, 2, 5), true);
    state.applyChange(change(0, 0, 3), false);
    expect(probe(state, 15));
  });
  test("insert after keeps it", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(0, 0, 5), true);
    state.applyChange(change(10, 10, 2), false);
    expect(probe(state, 15));
  });
  test("edit inside drops it", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(0, 0, 5), true);
    state.applyChange(change(2, 3, 0), false);
    expect(probe(state, 10));
  });
  test("edit touching the end drops it", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(0, 0, 5), true);
    state.applyChange(change(4, 4, 1), false);
    expect(probe(state, 10));
  });
  test("two mentions, one edited", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(0, 0, 4), true);
    state.applyChange(change(10, 10, 4), true);
    expect(probe(state, 20));
    state.applyChange(change(11, 12, 0), false);
    expect(probe(state, 20));
  });
  test("clear", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(0, 0, 4), true);
    state.clear();
    expect(probe(state, 10));
  });
  test("zero-length completion", () => {
    const state = new MentionCompletionState;
    state.applyChange(change(3, 3, 0), true);
    expect(probe(state, 6));
  });
});
