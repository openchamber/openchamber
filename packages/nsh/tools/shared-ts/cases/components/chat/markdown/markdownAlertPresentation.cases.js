import { describe, expect, test } from "bun:test";
import { alertIconName, alertTitleKey } from "@/components/chat/markdown/markdownAlertPresentation";

describe("alert tables", () => {
  test("icons", () => {
    expect(alertIconName);
  });
  test("title keys", () => {
    expect(alertTitleKey);
  });
});
