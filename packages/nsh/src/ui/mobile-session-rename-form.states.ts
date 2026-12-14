export type RenameHintKey =
  | "sessions.sidebar.session.menuHint.aiRename"
  | "sessions.aiRename.checking"
  | "sessions.aiRename.generating"
  | "sessions.aiRename.noCompletedTurns"
  | "sessions.aiRename.noSmallModel"
  | "sessions.aiRename.unsupported";

export type MobileSessionRenameFormState = {
  id: string;
  width: number;
  height?: number;
  direction: "ltr" | "rtl";
  props: {
    initialTitle: string;
    indent: number;
    placeholder?: string;
    className?: string;
  };
  ai?: { hintKey: RenameHintKey; disabled: boolean; pending?: boolean };
};

export const mobileSessionRenameFormId = "mobile-session-rename-form";

const name = (state: string) => `${mobileSessionRenameFormId}-${state}`;
const title = "Review workspace settings";
const ready = { hintKey: "sessions.sidebar.session.menuHint.aiRename", disabled: false } as const;

export const mobileSessionRenameFormStates: readonly MobileSessionRenameFormState[] = [
  { id: name("base"), width: 320, direction: "ltr", props: { initialTitle: title, indent: 24 } },
  { id: name("empty"), width: 320, direction: "ltr", props: { initialTitle: "", indent: 0 } },
  { id: name("compact"), width: 320, height: 20, direction: "ltr", props: {
    initialTitle: title,
    indent: 0,
    className: "h-[1lh] pe-0 typography-ui-label [&_button]:size-6 [&_button>svg]:size-3.5",
  } },
  { id: name("narrow"), width: 180, direction: "ltr", props: {
    initialTitle: "Review workspace settings and document the new defaults for every project",
    indent: 16,
  }, ai: ready },
  { id: name("rtl"), width: 320, direction: "rtl", props: {
    initialTitle: "",
    indent: 32,
    placeholder: "إعادة تسمية جلسة مراجعة إعدادات مساحة العمل",
    className: "bg-muted",
  }, ai: ready },
  { id: name("ai-ready"), width: 320, direction: "ltr", props: { initialTitle: title, indent: 24 }, ai: ready },
  { id: name("ai-empty-title"), width: 320, direction: "ltr", props: { initialTitle: "   ", indent: 24 }, ai: ready },
  { id: name("ai-checking"), width: 320, direction: "ltr", props: { initialTitle: title, indent: 24 },
    ai: { hintKey: "sessions.aiRename.checking", disabled: true } },
  { id: name("ai-pending"), width: 320, direction: "ltr", props: { initialTitle: title, indent: 24 },
    ai: { hintKey: "sessions.aiRename.generating", disabled: true, pending: true } },
  { id: name("ai-no-turns"), width: 320, direction: "ltr", props: { initialTitle: title, indent: 24 },
    ai: { hintKey: "sessions.aiRename.noCompletedTurns", disabled: true } },
  { id: name("ai-no-model"), width: 320, direction: "ltr", props: { initialTitle: title, indent: 24 },
    ai: { hintKey: "sessions.aiRename.noSmallModel", disabled: true } },
  { id: name("ai-unsupported"), width: 320, direction: "ltr", props: { initialTitle: title, indent: 24 },
    ai: { hintKey: "sessions.aiRename.unsupported", disabled: true } },
];

export const translatedMobileRename: MobileSessionRenameFormState = {
  id: name("translated"), width: 236, direction: "rtl",
  props: { initialTitle: "مراجعة إعدادات مساحة العمل", indent: 20 },
  ai: ready,
};
