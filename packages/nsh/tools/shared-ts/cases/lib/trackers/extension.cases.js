import { describe, expect, test } from "bun:test";
import { extensionTrackerGuest, isExtensionTrackerId } from "@/lib/trackers/extension";
const descriptor = (id) => ({ id, name: id });
const guests = [
  { id: "jira", name: "Jira", icon: "j", tracker: { name: "Jira" } },
  { id: "notes", name: "Notes", icon: "n" },
  { id: "", name: "Empty", icon: "e", tracker: { name: "Empty" } },
  { id: "ext-nested", name: "Nested", icon: "x", tracker: { name: "Nested" } }
];

describe("isExtensionTrackerId", () => {
  test("ids", () => {
    expect(["ext-jira", "ext-", "github", "", "EXT-jira", "xext-jira"].map(isExtensionTrackerId));
  });
});

describe("extensionTrackerGuest", () => {
  test("not an extension tracker", () => {
    expect(extensionTrackerGuest(descriptor("github"), guests));
  });
  test("guest with a tracker", () => {
    expect(extensionTrackerGuest(descriptor("ext-jira"), guests));
  });
  test("guest without a tracker", () => {
    expect(extensionTrackerGuest(descriptor("ext-notes"), guests));
  });
  test("unknown guest", () => {
    expect(extensionTrackerGuest(descriptor("ext-linear"), guests));
  });
  test("empty guest id", () => {
    expect(extensionTrackerGuest(descriptor("ext-"), guests));
  });
  test("double prefix", () => {
    expect(extensionTrackerGuest(descriptor("ext-ext-nested"), guests));
  });
  test("no guests", () => {
    expect(extensionTrackerGuest(descriptor("ext-jira"), []));
  });
});
