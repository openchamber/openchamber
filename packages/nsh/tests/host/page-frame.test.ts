import { describe, expect, test } from "nsh/test";

import { frameSandbox } from "../../src/host/page-frame";

const APP = "http://127.0.0.1:4100";
const allowed = (src: string) => new Set(frameSandbox(src, APP)?.split(" "));

describe("the sandbox of a previewed page", () => {
  test("a page of another site gets React's permissions and nothing more", () => {
    expect([...allowed("https://example.invalid/")].sort()).toEqual(["allow-forms", "allow-popups", "allow-same-origin", "allow-scripts"]);
    expect(allowed("http://127.0.0.1:5173/").has("allow-same-origin")).toBe(true);
  });

  test("a page at the app's own origin cannot reach the app's storage or document", () => {
    expect(allowed(`${APP}/anything`).has("allow-same-origin")).toBe(false);
  });

  test("an address that is not a web page gets no frame", () => {
    for (const src of ["javascript:alert(1)", " javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "blob:http://127.0.0.1:4100/x", "about:blank", ""]) {
      expect({ src, sandbox: frameSandbox(src, APP) }).toEqual({ src, sandbox: null });
    }
  });
});
