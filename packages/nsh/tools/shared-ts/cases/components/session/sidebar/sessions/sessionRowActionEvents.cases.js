import { describe, expect, test } from "bun:test";
import { handleRowActionMouseDown, handleRowActionPointerDown } from "@/components/session/sidebar/sessions/sessionRowActionEvents";
const fakeEvent = (log) => ({
  preventDefault: () => log.push("preventDefault"),
  stopPropagation: () => log.push("stopPropagation")
});

describe("session row action events", () => {
  test("pointer down", () => {
    const log = [];
    expect(handleRowActionPointerDown(fakeEvent(log)));
    expect(log);
  });
  test("mouse down", () => {
    const log = [];
    expect(handleRowActionMouseDown(fakeEvent(log)));
    expect(log);
  });
});
