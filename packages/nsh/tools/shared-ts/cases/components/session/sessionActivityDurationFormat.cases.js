import { describe, expect, test } from "bun:test";
import { formatSessionActivityDuration } from "@/components/session/sessionActivityDurationFormat";
const t = (key, params) => `${key} ${JSON.stringify(params)}`;

describe("formatSessionActivityDuration", () => {
  for (const ms of [0, -5000, 999, 1000, 59999, 60000, 61500, 3599999, 3600000, 3661000, 86400000, 360000000, 1.5, Number.NaN]) {
    test(`${ms} ms`, () => {
      expect(formatSessionActivityDuration(ms, t));
    });
  }
});
