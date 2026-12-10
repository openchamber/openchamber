import { describe, expect, test } from "bun:test";
import { referenceLinkChip } from "@/lib/messages/referenceLinkChip";
const asked = [];
const descriptorOf = (provider) => {
  asked.push(provider);
  if (provider === "gitlab")
    return { terminology: { changeRequestPrefix: "!", issuePrefix: "#" } };
  if (provider === "custom")
    return { terminology: { changeRequestPrefix: "CR-", issuePrefix: "ISS-" } };
  return { terminology: { changeRequestPrefix: "#", issuePrefix: "#" } };
};
const long = "A very long title that certainly goes past the forty-eight character chip limit";

describe("referenceLinkChip", () => {
  test("tracker item, linear", () => {
    expect(referenceLinkChip({ kind: "tracker-item", provider: "linear", identifier: "ENG-12", title: "Fix login" }, descriptorOf));
  });
  test("tracker item, unknown provider", () => {
    expect(referenceLinkChip({ kind: "tracker-item", provider: "jira", identifier: "PROJ-1", title: "Thing" }, descriptorOf));
  });
  test("change request, default provider", () => {
    expect(referenceLinkChip({ kind: "change-request", number: 42, title: "Add X" }, descriptorOf));
  });
  test("change request, gitlab", () => {
    expect(referenceLinkChip({ kind: "change-request", provider: "gitlab", number: 7, title: "MR" }, descriptorOf));
  });
  test("repository issue and discussion", () => {
    expect(referenceLinkChip({ kind: "repository-issue", number: 3, title: "Bug" }, descriptorOf));
    expect(referenceLinkChip({ kind: "repository-discussion", provider: "custom", number: 9, title: "Idea" }, descriptorOf));
  });
  test("guest", () => {
    expect(referenceLinkChip({ kind: "guest", id: "g-1", title: "Guest page" }, descriptorOf));
  });
  test("long title is cut", () => {
    expect(referenceLinkChip({ kind: "guest", id: "g", title: long }, descriptorOf));
  });
  test("title at the limit", () => {
    expect(referenceLinkChip({ kind: "guest", id: "g", title: "x".repeat(48) }, descriptorOf));
    expect(referenceLinkChip({ kind: "guest", id: "g", title: "x".repeat(49) }, descriptorOf));
  });
  test("cut point on a space is trimmed", () => {
    expect(referenceLinkChip({ kind: "guest", id: "g", title: `${"a".repeat(40)}       ${"b".repeat(20)}` }, descriptorOf));
  });
  test("empty title", () => {
    expect(referenceLinkChip({ kind: "repository-issue", number: 0, title: "" }, descriptorOf));
  });
  test("unicode title", () => {
    expect(referenceLinkChip({ kind: "guest", id: "г", title: "Заголовок \uD83D\uDE80".repeat(6) }, descriptorOf));
  });
  test("providers asked", () => {
    expect(asked);
  });
  test("unknown kind", () => {
    expect(referenceLinkChip({ kind: "other", title: "t" }, descriptorOf));
  });
});
