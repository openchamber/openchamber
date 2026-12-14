export type SessionsTabTitleState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    title: string;
  };
};

export const sessionsTabTitleStates: readonly SessionsTabTitleState[] = [
  { id: "sessions-tab-title-base", width: 320, direction: "ltr", props: {"title":"Example title"} },
  { id: "sessions-tab-title-title-long", width: 320, direction: "ltr", props: {"title":"Example title that runs long enough to wrap or truncate in a narrow frame"} },
  { id: "sessions-tab-title-narrow", width: 160, direction: "ltr", props: {"title":"Example title"} },
  { id: "sessions-tab-title-rtl", width: 320, direction: "rtl", props: {"title":"Example title"} },
];
