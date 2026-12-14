import { expect, test } from "nsh/test";

import { createBtwTranscriptFollow } from "../../../src/ported/hooks/useBtwTranscriptFollow";

function createTranscript() {
  const size = { width: 300, height: 200 };
  let height = size.height;
  let top = 0;
  let released = false;
  const calls: string[] = [];
  const end = () => height - size.height;
  const readScroll = () => ({ offset: { x: 0, y: top }, size, contentSize: { width: size.width, height } });
  const follow = createBtwTranscriptFollow((next) => { released = next; });
  follow.registerList({
    scroller: { scrollToEnd: () => { top = end(); } },
    readScroll,
    releaseEnd: () => { calls.push("release"); },
    resumeEnd: () => { calls.push("resume"); },
  });
  return {
    ...follow, calls, end,
    top: () => top,
    released: () => released,
    grow(by: number) { height += by; follow.onTimelineDataChange(); },
    scroll(next = top) { top = next; follow.onScroll(readScroll()); },
  };
}

test("follows streamed content growing without a new row", () => {
  const transcript = createTranscript();
  for (const by of [300, 120]) {
    transcript.grow(by);
    expect(transcript.top()).toBe(transcript.end());
  }
  expect(transcript.calls).toEqual([]);
  expect(transcript.released()).toBe(false);
});

test("growth and its resulting scroll event never release following", () => {
  const transcript = createTranscript();
  for (let step = 0; step < 5; step++) {
    transcript.grow(400);
    transcript.scroll();
  }
  expect(transcript.top()).toBe(transcript.end());
  expect(transcript.released()).toBe(false);
});

test("scrolling away keeps the reader in place until they return to the end", () => {
  const transcript = createTranscript();
  transcript.grow(600);
  const kept = transcript.end() - 150;
  transcript.scroll(kept);
  expect(transcript.released()).toBe(true);
  expect(transcript.calls).toEqual(["release"]);
  transcript.grow(250);
  expect(transcript.top()).toBe(kept);
  transcript.scroll(transcript.end());
  expect(transcript.released()).toBe(false);
  expect(transcript.calls).toEqual(["release", "resume"]);
  transcript.grow(90);
  expect(transcript.top()).toBe(transcript.end());
});

test("opening a row releases following only when the panel overflows", () => {
  const transcript = createTranscript();
  transcript.onRowExpand();
  expect(transcript.released()).toBe(false);
  transcript.grow(600);
  transcript.onRowExpand();
  expect(transcript.released()).toBe(true);
  const kept = transcript.top();
  transcript.grow(300);
  expect(transcript.top()).toBe(kept);
});
