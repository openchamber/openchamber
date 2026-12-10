import { describe, expect, test } from "bun:test";
import { dismissibleReviews } from "@/components/references/reviewDismissal";
const review = (id, state, login) => ({ id, state, author: login === null ? null : { login } });
const reviews = [
  review("1", "approved", "me"),
  review("2", "approved", "you"),
  review("3", "changes_requested", "you"),
  review("4", "commented", "you"),
  review("5", "changes_requested", "me"),
  review("6", "approved", null),
  review("7", "dismissed", "you")
];

describe("dismissibleReviews", () => {
  test("no mode", () => {
    expect(dismissibleReviews(reviews, null, "me"));
  });
  test("no viewer", () => {
    expect(dismissibleReviews(reviews, "others", null));
  });
  test("own", () => {
    expect(dismissibleReviews(reviews, "own", "me"));
  });
  test("others", () => {
    expect(dismissibleReviews(reviews, "others", "me"));
  });
  test("others with empty viewer login", () => {
    expect(dismissibleReviews(reviews, "others", ""));
  });
  test("own with unknown viewer", () => {
    expect(dismissibleReviews(reviews, "own", "nobody"));
  });
  test("empty reviews", () => {
    expect(dismissibleReviews([], "others", "me"));
  });
});
