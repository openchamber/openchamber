import { describe, expect, test } from "bun:test";
import {
  readTrackerItemRequest,
  requestTrackerItemOpen,
  subscribeTrackerItemRequests,
  takeTrackerItemRequest
} from "@/lib/trackerItemRequests";
const log = [];
const handoff = (name) => ({
  open: (url) => {
    log.push(`${name} open ${url}`);
    return true;
  },
  release: () => {
    log.push(`${name} release`);
  }
});
const clearPending = () => {
  const current = readTrackerItemRequest();
  if (current)
    takeTrackerItemRequest(current);
  log.length = 0;
};
const view = () => {
  const current = readTrackerItemRequest();
  return current && { url: current.url, directory: current.directory, loadedTab: current.loadedTab, hasHandoff: current.handoff !== undefined };
};

describe("tracker item requests", () => {
  test("blank url releases the handoff and keeps nothing", () => {
    clearPending();
    requestTrackerItemOpen({ url: "   ", directory: "/repo" }, handoff("h1"));
    expect([view(), [...log]]);
  });
  test("request is trimmed and stored", () => {
    clearPending();
    requestTrackerItemOpen({ url: "  https://example.com/i/1  ", directory: "  /repo  ", loadedTab: true });
    expect(view());
    requestTrackerItemOpen({ url: "https://example.com/i/2", directory: "   " });
    expect(view());
    requestTrackerItemOpen({ url: "https://example.com/i/3", directory: null, loadedTab: false });
    expect(view());
  });
  test("a new request releases the previous handoff", () => {
    clearPending();
    requestTrackerItemOpen({ url: "a", directory: null }, handoff("first"));
    requestTrackerItemOpen({ url: "b", directory: null }, handoff("second"));
    expect([view(), [...log]]);
  });
  test("listeners fire per stored request and unsubscribe", () => {
    clearPending();
    const calls = [];
    const unsubscribe = subscribeTrackerItemRequests(() => {
      calls.push(readTrackerItemRequest()?.url ?? "none");
    });
    requestTrackerItemOpen({ url: "one", directory: null });
    requestTrackerItemOpen({ url: "", directory: null });
    requestTrackerItemOpen({ url: "two", directory: null });
    unsubscribe();
    unsubscribe();
    requestTrackerItemOpen({ url: "three", directory: null });
    expect(calls);
  });
  test("take only the current request", () => {
    clearPending();
    requestTrackerItemOpen({ url: "first", directory: null });
    const first = readTrackerItemRequest();
    requestTrackerItemOpen({ url: "second", directory: null });
    const second = readTrackerItemRequest();
    expect(first ? takeTrackerItemRequest(first) : "missing");
    expect(second ? takeTrackerItemRequest(second) : "missing");
    expect(readTrackerItemRequest());
    expect(second ? takeTrackerItemRequest(second) : "missing");
  });
});
