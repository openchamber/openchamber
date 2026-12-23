import { describe, expect, test } from "nsh/test";

import { macosMajorOf, macWindowTitleBar, titleBarLayout } from "../../src/host/title-bar-layout";

const mac = { chrome: "mac", macosMajor: 26, lightsShown: true, direction: "ltr", controlsSide: "right" } as const;
const frameless = { ...mac, chrome: "frameless", lightsShown: false } as const;

describe("title bar layout", () => {
  test("macOS keeps the header clear of the window buttons, and gives the room back in full screen", () => {
    expect(titleBarLayout(mac)).toMatchObject({ height: 44, startInset: 88, headerEnd: 10 });
    expect(titleBarLayout({ ...mac, lightsShown: false })).toMatchObject({ height: 44, startInset: 12, headerEnd: 10 });
  });

  test("the window buttons stay on the left in a right-to-left interface", () => {
    expect(titleBarLayout({ ...mac, direction: "rtl" })).toMatchObject({ startInset: 10, headerEnd: 88 });
    expect(titleBarLayout({ ...mac, direction: "rtl", lightsShown: false })).toMatchObject({ startInset: 10, headerEnd: 10 });
  });

  test("the header height and the window buttons follow the macOS version", () => {
    expect(titleBarLayout({ ...mac, macosMajor: 15 }).height).toBe(56);
    expect(macWindowTitleBar(15)).toEqual({ style: "hidden", height: 56, controlsOffset: { x: 16, y: 17 } });
    expect(macWindowTitleBar(26)).toEqual({ style: "hidden", height: 44, controlsOffset: { x: 14, y: 15 } });
    expect([macosMajorOf("27.2.0"), macosMajorOf("10.15.7")]).toEqual([27, 15]);
  });

  test("the browser's header is shorter than one that holds window buttons", () => {
    expect(titleBarLayout({ ...mac, chrome: "none", lightsShown: false })).toMatchObject({ height: 40, startInset: 12, headerEnd: 10 });
  });

  test("the app's own window buttons take the header's end only on the side the user picked", () => {
    expect(titleBarLayout(frameless)).toMatchObject({ height: 48, startInset: 12, headerEnd: 0, controlsAtEnd: "right" });
    expect(titleBarLayout({ ...frameless, controlsSide: "left" })).toMatchObject({ headerEnd: 10, controlsAtEnd: null });
    expect(titleBarLayout({ ...frameless, direction: "rtl" })).toMatchObject({ headerEnd: 12, controlsAtEnd: null });
    expect(titleBarLayout({ ...frameless, direction: "rtl", controlsSide: "left" })).toMatchObject({ headerEnd: 0, controlsAtEnd: "left" });
  });
});
