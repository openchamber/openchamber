import { describe, expect, test } from "bun:test";
import { reviewDismissMode, reviewUndismiss } from "@/lib/source-control/reviewDismissal";
const descriptor = (capabilities) => ({ id: "x", capabilities });
const descriptors = [
  descriptor(undefined),
  descriptor({ reviewThreads: { start: true, reply: true, resolve: true } }),
  descriptor({ reviewDismiss: "others" }),
  descriptor({ reviewDismiss: "own", reviewUndismiss: true }),
  descriptor({ reviewUndismiss: false }),
  descriptor({ reviewUndismiss: "true" })
];

describe("reviewDismissMode", () => {
  test("capabilities", () => {
    expect(descriptors.map(reviewDismissMode));
  });
});

describe("reviewUndismiss", () => {
  test("capabilities", () => {
    expect(descriptors.map(reviewUndismiss));
  });
});
