import { expect, test } from "bun:test";
import { createGuestFrameSubscriptions } from "@/lib/guests/frame-subscriptions";

test("replacement and frame teardown stop the old observers", () => {
  const ended = [];
  const frame = createGuestFrameSubscriptions();
  const observe = (label) => () => () => ended.push(label);
  frame.subscribeTo("scope", observe("first"));
  frame.subscribeTo("scope", observe("replacement"));
  frame.subscribeTo("other", observe("other"));
  expect(ended).toEqual(["first"]);
  frame.unsubscribeFrom("other");
  frame.clearSubscriptions();
  frame.clearSubscriptions();
  expect(ended).toEqual(["first", "other", "replacement"]);
});

test("a frame can replace an observer at the subscription limit", () => {
  const frame = createGuestFrameSubscriptions();
  const observe = () => () => {};
  for (let index = 0; index < 32; index += 1) frame.subscribeTo(String(index), observe);
  frame.subscribeTo("0", observe);
  expect(() => frame.subscribeTo("over-limit", observe)).toThrow("At most 32 subscriptions per frame.");
});
