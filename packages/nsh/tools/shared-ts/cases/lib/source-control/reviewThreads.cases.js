import { describe, expect, test } from "bun:test";
import { reviewThreadCapability } from "@/lib/source-control/reviewThreads";
const descriptor = (capabilities) => ({ id: "x", capabilities });

describe("reviewThreadCapability", () => {
  test("not declared", () => {
    expect([reviewThreadCapability(descriptor(undefined)), reviewThreadCapability(descriptor({}))]);
  });
  test("declared", () => {
    expect([
      reviewThreadCapability(descriptor({ reviewThreads: { start: true, reply: false, resolve: false } })),
      reviewThreadCapability(descriptor({ reviewThreads: { start: false, reply: false, resolve: true } }))
    ]);
  });
});
