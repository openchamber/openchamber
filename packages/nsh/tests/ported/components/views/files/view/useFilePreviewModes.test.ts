import { afterEach, describe, expect, test } from "nsh/test";

import "../../../../../../src/host/storage";
import {
  HTML_VIEWER_MODE_KEY,
  JSON_VIEWER_MODE_KEY,
  MD_VIEWER_MODE_KEY,
  storedJsonMode,
  storedPreviewMode,
} from "../../../../../../src/ported/components/views/files/view/useFilePreviewModes";

afterEach(() => {
  for (const key of [MD_VIEWER_MODE_KEY, HTML_VIEWER_MODE_KEY, JSON_VIEWER_MODE_KEY]) localStorage.removeItem(key);
});

describe("useFilePreviewModes", () => {
  test("the stored Markdown and HTML modes win over the settings default, as React reads them", () => {
    localStorage.setItem(MD_VIEWER_MODE_KEY, "preview");
    localStorage.setItem(HTML_VIEWER_MODE_KEY, "edit");
    expect(storedPreviewMode(MD_VIEWER_MODE_KEY, "edit")).toBe("preview");
    expect(storedPreviewMode(HTML_VIEWER_MODE_KEY, "preview")).toBe("edit");
  });

  test("nothing stored, or a value that is not a mode, gives the settings default", () => {
    expect(storedPreviewMode(MD_VIEWER_MODE_KEY, "edit")).toBe("edit");
    localStorage.setItem(MD_VIEWER_MODE_KEY, "split");
    expect(storedPreviewMode(MD_VIEWER_MODE_KEY, "preview")).toBe("preview");
  });

  test("the JSON mode is read from its own key, tree or text", () => {
    expect(storedJsonMode("tree")).toBe("tree");
    localStorage.setItem(JSON_VIEWER_MODE_KEY, "text");
    expect(storedJsonMode("tree")).toBe("text");
    localStorage.setItem(JSON_VIEWER_MODE_KEY, "preview");
    expect(storedJsonMode("text")).toBe("text");
  });
});
