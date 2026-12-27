import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";

import reactDark from "../../units/browser-pane/react.dark.layout.json";
import reactLight from "../../units/browser-pane/react.light.layout.json";
import { BROWSER_PANE_ID } from "../../src/ui/browser-pane.states";
import { pageFailureOf } from "../../src/ui/browser-pane";
import { openUnit } from "../helpers/open-unit";

describe("BrowserPane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the pane has React's size, ${scheme}`, async () => {
      const app = await openUnit("browser-pane", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${BROWSER_PANE_ID}-frame`);
      if (!expected) return;
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${BROWSER_PANE_ID}-frame`)?.height }, { id: expected?.testID, height: expected.bounds.height });
    });
  }

  test("an empty tab shows no loading bar, failure or wait", async () => {
    const app = await openUnit("browser-pane");
    expect(app.count(`id:${BROWSER_PANE_ID}-progress`)).toBe(0);
    expect(app.count(`id:${BROWSER_PANE_ID}-failed`)).toBe(0);
    expect(app.count(`id:${BROWSER_PANE_ID}-waiting`)).toBe(0);
    expect(app.shows(`id:${BROWSER_PANE_ID}-stage`)).toBe(true);
  });

  test("zoom is asked of the app, not run as a script in the page", async () => {
    const app = await open("./browser-pane-zoom-app.tsx", { platform: "macos", width: 900, height: 700 });
    await app.waitFor("id:zoom-asked");
    await app.press("id:toolbar-more");
    await app.waitFor("text:Zoom in");
    await app.press("text:Zoom in");
    await app.waitFor("text:asked 1.0954");
  });

  test("a page's failure keeps its cause, and a replaced load is none", () => {
    expect(pageFailureOf({ message: "refused", code: "NSURLErrorDomain:-1004" })).toEqual({ crashed: false, code: -102, description: "refused" });
    expect(pageFailureOf({ message: "gone", code: "ERR_NSH_WEBVIEW_TERMINATED" })?.crashed).toBe(true);
    expect(pageFailureOf({ message: "odd" })).toEqual({ crashed: false, code: -2000, description: "odd" });
    expect(pageFailureOf({ message: "", code: "NSURLErrorDomain:-999" })).toBeNull();
    expect(pageFailureOf({ message: "", code: "WebKitErrorDomain:102" })).toBeNull();
  });
});
