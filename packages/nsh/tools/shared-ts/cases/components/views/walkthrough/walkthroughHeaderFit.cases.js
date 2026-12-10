import { describe, expect, test } from "bun:test";
import { WALKTHROUGH_HEADER_FIT, WALKTHROUGH_HEADER_PICKER_ATTRIBUTE } from "@/components/views/walkthrough/walkthroughHeaderFit";

describe("walkthrough header fit", () => {
  test("values", () => {
    expect({ WALKTHROUGH_HEADER_PICKER_ATTRIBUTE, WALKTHROUGH_HEADER_FIT });
  });
});
