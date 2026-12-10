import { describe, expect, test } from "bun:test";
import { landsWithIt, mergeChoiceOf } from "@/components/sourceBoard/mergeChoice";
const req = (name, status) => ({ name, status });

describe("mergeChoiceOf", () => {
  test("remembered method allowed", () => {
    expect(mergeChoiceOf({ allowed: ["merge", "squash", "rebase"], remembered: "rebase", checksRequirements: false, requirements: undefined }));
  });
  test("remembered method not allowed falls back to first", () => {
    expect(mergeChoiceOf({ allowed: ["merge", "squash"], remembered: "rebase", checksRequirements: false, requirements: undefined }));
  });
  test("unknown methods are filtered", () => {
    expect(mergeChoiceOf({ allowed: ["fast-forward", "squash", "SQUASH"], remembered: "merge", checksRequirements: false, requirements: undefined }));
  });
  test("nothing allowed", () => {
    expect(mergeChoiceOf({ allowed: [], remembered: "squash", checksRequirements: true, requirements: [] }));
  });
  test("submit with all requirements satisfied", () => {
    expect(mergeChoiceOf({ allowed: ["submit"], remembered: "squash", checksRequirements: true, requirements: [req("a", "satisfied"), req("b", "overridden"), req("c", "not-applicable"), req("d", "forced")] }));
  });
  test("submit with unmet requirements", () => {
    expect(mergeChoiceOf({ allowed: ["submit"], remembered: "squash", checksRequirements: true, requirements: [req("a", "unsatisfied"), req("b", "satisfied"), req("c", "error")] }));
  });
  test("submit without requirements, unreadable", () => {
    expect(mergeChoiceOf({ allowed: ["submit"], remembered: "squash", checksRequirements: true, requirements: undefined, requirementsUnreadable: true }));
  });
  test("submit without requirements, readable", () => {
    expect(mergeChoiceOf({ allowed: ["submit"], remembered: "squash", checksRequirements: true, requirements: undefined }));
  });
  test("submit not mergeable", () => {
    expect(mergeChoiceOf({ allowed: ["submit"], remembered: "squash", checksRequirements: true, requirements: [], mergeable: false }));
  });
  test("submit mergeable true", () => {
    expect(mergeChoiceOf({ allowed: ["submit"], remembered: "squash", checksRequirements: true, requirements: [], mergeable: true }));
  });
  test("submit with unmet and not mergeable", () => {
    expect(mergeChoiceOf({ allowed: ["submit"], remembered: "squash", checksRequirements: true, requirements: [req("x", "error")], mergeable: false }));
  });
  test("submit but requirements not checked", () => {
    expect(mergeChoiceOf({ allowed: ["submit"], remembered: "squash", checksRequirements: false, requirements: [req("x", "unsatisfied")], mergeable: false }));
  });
  test("non-submit method ignores mergeable false", () => {
    expect(mergeChoiceOf({ allowed: ["squash", "submit"], remembered: "squash", checksRequirements: true, requirements: undefined, mergeable: false }));
  });
});
const layer = (number, state) => ({ number, state, title: `#${number}`, url: "", draft: false, head: `b${number}` });
const stack = (number, layers) => ({ number, base: "main", layers });

describe("landsWithIt", () => {
  const layers = [layer(1, "open"), layer(2, "merged"), layer(3, "open"), layer(4, "open")];
  test("no stack", () => {
    expect(landsWithIt({ stack: null, number: 3, method: "squash" }));
  });
  test("no method", () => {
    expect(landsWithIt({ stack: stack(9, layers), number: 3, method: null }));
  });
  test("non-submit method with no stack number", () => {
    expect(landsWithIt({ stack: stack(null, layers), number: 3, method: "merge" }));
  });
  test("submit with no stack number", () => {
    expect(landsWithIt({ stack: stack(null, layers), number: 4, method: "submit" }));
  });
  test("open layers below", () => {
    expect(landsWithIt({ stack: stack(9, layers), number: 4, method: "squash" }));
  });
  test("bottom layer", () => {
    expect(landsWithIt({ stack: stack(9, layers), number: 1, method: "squash" }));
  });
  test("number not in stack", () => {
    expect(landsWithIt({ stack: stack(9, layers), number: 42, method: "squash" }));
  });
  test("closed layers excluded", () => {
    expect(landsWithIt({ stack: stack(9, [layer(1, "closed"), layer(2, "open"), layer(3, "open")]), number: 3, method: "rebase" }));
  });
  test("empty layers", () => {
    expect(landsWithIt({ stack: stack(9, []), number: 1, method: "squash" }));
  });
});
