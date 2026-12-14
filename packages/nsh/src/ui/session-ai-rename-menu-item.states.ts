const prefix = "session-ai-rename-menu-item";

export const sessionAiRenameFixture = {
  trigger: `${prefix}-trigger`,
  locale: "de",
  triggerLabel: "header.sessionActions.openAria",
  actionLabel: "sessions.aiRename.action",
} as const;

const standardHint = "sessions.sidebar.session.menuHint.aiRename";
const checkingHint = "sessions.aiRename.checking";

export const sessionAiRenameMenuItemStates = ([
  { name: "checking", hint: checkingHint, disabled: true, pending: false },
  { name: "empty", hint: "sessions.aiRename.noCompletedTurns", disabled: true, pending: false },
  { name: "pending", hint: "sessions.aiRename.generating", disabled: true, pending: true },
  { name: "unsupported", hint: "sessions.aiRename.unsupported", disabled: true, pending: false },
  { name: "missing-directory", hint: checkingHint, disabled: true, pending: false },
  { name: "no-small-model", hint: "sessions.aiRename.noSmallModel", disabled: true, pending: false },
  { name: "narrow", hint: standardHint, disabled: false, pending: false, width: 154 },
  { name: "rtl", hint: standardHint, disabled: false, pending: false, direction: "rtl" },
  { name: "ready", hint: standardHint, disabled: false, pending: false },
  { name: "error", hint: standardHint, disabled: false, pending: false },
] as const).map((state) => ({
  ...state,
  id: `${prefix}-${state.name}`,
  directory: state.name === "missing-directory" ? null : `/fixture/${state.name}`,
  width: "width" in state ? state.width : 320,
  direction: "direction" in state ? state.direction : "ltr",
} as const));

export type SessionAiRenameMenuItemState = typeof sessionAiRenameMenuItemStates[number];
