export type SessionTrustPausedRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { directory: string };
};

export const sessionTrustPausedRowLocale = "ar";

export const sessionTrustPausedRowStates: readonly SessionTrustPausedRowState[] = [
  { id: "session-trust-paused-row-base", width: 640, direction: "ltr", props: { directory: "/projects/openchamber" } },
  { id: "session-trust-paused-row-narrow", width: 250, direction: "ltr", props: { directory: "/projects/a-long-project-directory-with-several-parts/" } },
  { id: "session-trust-paused-row-root", width: 640, direction: "ltr", props: { directory: "/" } },
  { id: "session-trust-paused-row-rtl", width: 425, direction: "rtl", props: { directory: "/projects/مشروع-الأرشيف-والمستندات" } },
  { id: "session-trust-paused-row-windows", width: 410, direction: "ltr", props: { directory: "c:\\projects\\Archive\\" } },
  { id: "session-trust-paused-row-drive-root", width: 410, direction: "ltr", props: { directory: "c:\\" } },
  { id: "session-trust-paused-row-empty", width: 410, direction: "ltr", props: { directory: "" } },
];
