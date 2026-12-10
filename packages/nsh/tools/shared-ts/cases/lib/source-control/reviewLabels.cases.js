import { describe, expect, test } from "bun:test";
import { formatVoteValue, reviewLabelsOf } from "@/lib/source-control/reviewLabels";
const descriptor = (reviewModel) => ({ id: "x", features: { reviewModel } });
const voteLabels = [
  { name: "Code-Review", values: [], defaultValue: 0, permitted: [-2, -1, 0, 1, 2], blocking: true, status: "neutral", votes: [] }
];

describe("reviewLabelsOf", () => {
  test("verdict model", () => {
    expect([reviewLabelsOf(descriptor("verdict"), null), reviewLabelsOf(descriptor("verdict"), { voteLabels })]);
  });
  test("votes model", () => {
    expect([
      reviewLabelsOf(descriptor("votes"), { voteLabels }),
      reviewLabelsOf(descriptor("votes"), {}),
      reviewLabelsOf(descriptor("votes"), null),
      reviewLabelsOf(descriptor("votes"), undefined)
    ]);
  });
  test("unknown model falls back to verdict", () => {
    expect(reviewLabelsOf(descriptor("other"), { voteLabels }));
  });
});

describe("formatVoteValue", () => {
  test("values", () => {
    expect([2, 1, 0, -0, -1, -2, 0.5, Number.NaN].map(formatVoteValue));
  });
});
