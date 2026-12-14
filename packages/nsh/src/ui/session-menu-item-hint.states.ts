export type SessionMenuItemHintState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    hint: string;
    children: string;
  };
};

export const sessionMenuItemHintStates: readonly SessionMenuItemHintState[] = [
  { id: "session-menu-item-hint-base", width: 320, direction: "ltr", props: {"hint":"Example text for the preview","children":"Example content"} },
  { id: "session-menu-item-hint-hint-long", width: 320, direction: "ltr", props: {"hint":"Example text for the preview that runs long enough to wrap or truncate in a narrow frame","children":"Example content"} },
  { id: "session-menu-item-hint-children-long", width: 320, direction: "ltr", props: {"hint":"Example text for the preview","children":"Example content that runs long enough to wrap or truncate in a narrow frame"} },
  { id: "session-menu-item-hint-narrow", width: 160, direction: "ltr", props: {"hint":"Example text for the preview","children":"Example content"} },
  { id: "session-menu-item-hint-rtl", width: 320, direction: "rtl", props: {"hint":"Example text for the preview","children":"Example content"} },
];
