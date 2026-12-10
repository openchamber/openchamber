import { describe, expect, test } from "bun:test";
import { getPinnedZoneHeaderHeight } from "@/components/session/sidebar/projects/pinnedZoneHeader";
const root = (heights, log = []) => ({
  querySelector: (selector) => {
    log.push(selector);
    return heights === null ? null : { children: heights.map((height) => ({ getBoundingClientRect: () => ({ height }) })) };
  }
});

describe("getPinnedZoneHeaderHeight", () => {
  test("no layer", () => {
    expect(getPinnedZoneHeaderHeight(root(null)));
  });
  test("empty layer", () => {
    expect(getPinnedZoneHeaderHeight(root([])));
  });
  test("tallest child wins", () => {
    expect(getPinnedZoneHeaderHeight(root([24, 31.5, 12])));
  });
  test("negative heights", () => {
    expect(getPinnedZoneHeaderHeight(root([-5, -1])));
  });
  test("selector used", () => {
    const log = [];
    getPinnedZoneHeaderHeight(root([1], log));
    expect(log);
  });
});
