import { describe, expect, test } from "nsh/test";

import type { FrameValue } from "../../src/host/guest-frame-channel";
import { guestPageDocument, openGuestPageMessage } from "../../src/host/guest-frame-page";

describe("the document around an extension's page", () => {
  test("lets the page's frame go only to the page itself and gives it no origin", () => {
    const html = guestPageDocument({ src: "http://localhost:3000/api/guests/a;b/files/index.html?token=1&x=2" });
    expect(html).toContain('content="frame-src http://localhost:3000/api/guests/a%3Bb/files/index.html"');
    expect(html).toContain('<iframe sandbox="allow-scripts" src="http://localhost:3000/api/guests/a;b/files/index.html?token=1&amp;x=2"></iframe>');
  });

  test("keeps a page's own markup inside the frame", () => {
    const html = guestPageDocument({ src: "", srcDoc: '</iframe><script>top.x = "1"</script>' });
    expect(html).toContain("content=\"frame-src 'none'\"");
    expect(html).toContain('srcdoc="&lt;/iframe>&lt;script>top.x = &quot;1&quot;&lt;/script>"');
  });

  const opened = (data: FrameValue) => openGuestPageMessage({ data, ports: [] }, { srcDoc: "<p>page</p>" });

  test("only the wrapper itself can say that the page left", () => {
    expect(opened({ retired: true })).toBe("retired");
    expect(opened({ message: { retired: true }, clicked: false })).toEqual({ data: { retired: true }, clicked: false, ports: [] });
  });

  test("takes the click only from the document around the page", () => {
    expect(opened({ message: { type: "hello" }, clicked: true })).toEqual({ data: { type: "hello" }, clicked: true, ports: [] });
    expect(opened({ type: "block-answer", payload: { text: "x" } })).toBeNull();
  });
});
