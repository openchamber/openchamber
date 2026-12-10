import { describe, expect, test } from "bun:test";
import { mergeReviewerEntries } from "@/components/references/reviewerEntries";
const person = (login, state) => state ? { id: login, login, state } : { id: login, login };
const review = (id, state, login, avatarUrl) => ({
  id,
  state,
  author: login === null ? null : avatarUrl ? { login, avatarUrl } : { login }
});

describe("mergeReviewerEntries", () => {
  test("only requested reviewers, no states or reviews", () => {
    expect(mergeReviewerEntries({ reviewers: [person("a"), person("b")] }));
  });
  test("empty pull", () => {
    expect(mergeReviewerEntries({ reviewers: [] }));
  });
  test("empty pull with empty states", () => {
    expect(mergeReviewerEntries({ reviewers: [], reviewerStates: [] }));
  });
  test("states only", () => {
    expect(mergeReviewerEntries({
      reviewers: [person("c")],
      reviewerStates: [person("a", "approved"), person("b", "changes_requested")]
    }));
  });
  test("reviews decide state", () => {
    expect(mergeReviewerEntries({
      reviewers: [person("pend")],
      reviews: [
        review("r1", "approved", "alice", "https://a/alice"),
        review("r2", "commented", "bob"),
        review("r3", "changes_requested", "alice"),
        review("r4", "dismissed", "carol"),
        review("r5", "approved", null)
      ]
    }));
  });
  test("dismissed latest overrides state", () => {
    expect(mergeReviewerEntries({
      reviewers: [],
      reviewerStates: [person("x", "approved")],
      reviews: [review("r1", "dismissed", "x")]
    }));
  });
  test("pending state replaced by latest review", () => {
    expect(mergeReviewerEntries({
      reviewers: [],
      reviewerStates: [person("x", "pending")],
      reviews: [review("r1", "commented", "x")]
    }));
  });
  test("known state kept over latest review", () => {
    expect(mergeReviewerEntries({
      reviewers: [],
      reviewerStates: [person("x", "changes_requested")],
      reviews: [review("r1", "approved", "x")]
    }));
  });
  test("reviewer without anything becomes pending", () => {
    expect(mergeReviewerEntries({
      reviewers: [person("lonely")],
      reviewerStates: []
    }));
  });
  test("sort order across all states", () => {
    expect(mergeReviewerEntries({
      reviewers: [person("p")],
      reviewerStates: [person("d", "dismissed"), person("c", "commented"), person("a", "approved"), person("r", "changes_requested")]
    }).map((entry) => [entry.key, entry.state]));
  });
});
