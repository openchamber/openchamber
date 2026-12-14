export type BrowserFrameState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    src: string;
    waitMs?: number;
    title?: string;
  };
  loaded?: boolean;
};

export const BROWSER_FRAME_HEIGHT = 96;
export const BROWSER_FRAME_WAIT_MS = 3000;
export const BROWSER_FRAME_LATE_LOAD_MS = 4500;

export const browserFrameStates: readonly BrowserFrameState[] = [
  { id: "browser-frame-loading", width: 360, direction: "ltr", props: { src: "about:blank", waitMs: BROWSER_FRAME_WAIT_MS } },
  { id: "browser-frame-waiting", width: 360, direction: "ltr", props: { src: "about:blank", waitMs: 0 } },
  { id: "browser-frame-loaded", width: 360, direction: "ltr", props: { src: "about:blank" }, loaded: true },
  { id: "browser-frame-narrow", width: 150, direction: "ltr", props: { src: "about:blank" } },
  {
    id: "browser-frame-rtl",
    width: 360,
    direction: "rtl",
    props: { src: "about:blank", title: "معاينة الصفحة الرئيسية للمشروع وتفاصيل إعدادات العرض على الأجهزة المحمولة" },
  },
];
