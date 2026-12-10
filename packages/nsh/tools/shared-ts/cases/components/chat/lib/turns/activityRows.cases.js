import { describe, expect, test } from "bun:test";
import { isToolRowShown } from "@/components/chat/lib/turns/activityRows";
const tool = (state) => ({ id: "p", type: "tool", tool: "bash", state });

describe("isToolRowShown", () => {
  for (const status of ["pending", "running", "started"]) {
    test(`running status ${status}`, () => {
      expect(isToolRowShown(tool({ status })));
    });
  }
  test("completed in order", () => {
    expect(isToolRowShown(tool({ status: "completed", time: { start: 10, end: 20 } })));
  });
  test("completed same instant", () => {
    expect(isToolRowShown(tool({ status: "completed", time: { start: 10, end: 10 } })));
  });
  test("completed end before start", () => {
    expect(isToolRowShown(tool({ status: "completed", time: { start: 20, end: 10 } })));
  });
  test("error in order", () => {
    expect(isToolRowShown(tool({ status: "error", time: { start: 0, end: 0 } })));
  });
  test("error reversed", () => {
    expect(isToolRowShown(tool({ status: "error", time: { start: 5, end: -1 } })));
  });
  test("unknown status", () => {
    expect(isToolRowShown(tool({ status: "queued" })));
  });
  test("missing status", () => {
    expect(isToolRowShown(tool({})));
  });
});
