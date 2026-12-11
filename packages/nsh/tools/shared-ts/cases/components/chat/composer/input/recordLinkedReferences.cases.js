import { describe, expect, test } from "bun:test";
import * as m from "@/components/chat/composer/input/recordLinkedReferences";

// why: a reference that links an issue stamps it with Date.now() and sends a session update
// through sync/session-actions that nobody awaits; only the paths that send nothing are recorded.
const counting = (run) => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("{}", { status: 500 });
  };
  try {
    return { value: run(), calls };
  } finally {
    globalThis.fetch = original;
  }
};

describe("recordLinkedReferences", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("nothing to link sends nothing", () => {
    expect(counting(() => m.recordLinkedReferences("s1", "/work/repo", [])));
    const page = { kind: "shared-page", shareKey: "h/x", receivedId: null, host: "h", title: null, opened: false, contextText: "" };
    expect(counting(() => m.recordLinkedReferences("s1", null, [page, page])));
  });
});
