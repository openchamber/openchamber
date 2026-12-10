import { describe, expect, test } from "bun:test";
import { MAX_MOBILE_COMPOSER_LINES, MAX_VISIBLE_COMPOSER_LINES, MOBILE_COMPOSER_BOUND_GAP_PX } from "@/components/chat/composer/input/composerInputLimits";

describe("limits", () => {
  test("values", () => {
    expect(MAX_VISIBLE_COMPOSER_LINES);
    expect(MAX_MOBILE_COMPOSER_LINES);
    expect(MOBILE_COMPOSER_BOUND_GAP_PX);
  });
});
