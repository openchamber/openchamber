import type { BrowserAuthPromptProps } from "./browser-auth-prompt";

export type BrowserAuthPromptState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<BrowserAuthPromptProps, "request" | "displayUrl">;
};

export const authFixtureHeight = 324;
export const authFixtureLocale = "ar";

export const browserAuthPromptStates: readonly BrowserAuthPromptState[] = [
  { id: "browser-auth-prompt-idle", width: 96, direction: "ltr", props: {} },
  {
    id: "browser-auth-prompt-narrow",
    width: 280,
    direction: "ltr",
    props: { request: { requestId: "retry", webContentsId: 2, url: "http://localhost:4748/", retry: true } },
  },
  {
    id: "browser-auth-prompt-rtl",
    width: 384,
    direction: "rtl",
    props: {
      request: {
        requestId: "rtl",
        webContentsId: 3,
        url: "https://preview.with-a-long-project-name.and-another-long-subdomain.example:8443/path",
        retry: false,
      },
    },
  },
  {
    id: "browser-auth-prompt-base",
    width: 416,
    direction: "ltr",
    props: { request: { requestId: "base", webContentsId: 7, url: "http://localhost:4747/", retry: false } },
  },
];
