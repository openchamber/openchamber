import { describe, expect, test } from "bun:test";
import { GIT_PANEL_HEADER_FIT, GIT_PANEL_REVIEW_MENU_STEP, REVIEW_SCOPE_TOOLBAR_FIT } from "@/components/views/git/gitPanelHeaderFit";

describe("git panel header fit", () => {
  test("values", () => {
    expect({ GIT_PANEL_REVIEW_MENU_STEP, GIT_PANEL_HEADER_FIT, REVIEW_SCOPE_TOOLBAR_FIT });
  });
});
