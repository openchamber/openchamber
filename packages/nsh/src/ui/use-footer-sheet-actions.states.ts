const prefix = "use-footer-sheet-actions";
const all = ["copy", "copy-link", "review-transfer", "share-image", "select-messages", "tts", "save-as-plan", "pin-context", "fork-from-here", "fork", "extra", "extra-second"];
const disabledWithoutText = ["copy", "review-transfer", "share-image", "select-messages", "save-as-plan"];

export const footerSpeechText = "  Read the complete assistant response.  ";
export const footerLongLabel = "Send the complete implementation response and all the accompanying review notes to the original reviewer";

type Settings = {
  full?: boolean;
  copy?: "async-success" | "async-declined" | "void";
  mini?: boolean;
  review?: boolean;
  pinned?: boolean;
  pinPending?: boolean;
  playing?: boolean;
  noProject?: boolean;
  noText?: boolean;
  blankSpeech?: boolean;
  longTooltip?: boolean;
  omitPointerRows?: boolean;
};

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Settings;
  rows: readonly string[];
  disabled: readonly string[];
};

function fixtureState(
  name: string,
  props: Settings,
  rows: readonly string[],
  { width = 270, direction = "ltr", disabled = [] }: Partial<Pick<State, "width" | "direction" | "disabled">> = {},
): State {
  return { id: `${prefix}-${name}`, width, direction, props, rows, disabled };
}

export const footerSheetColumns = [
  [
    fixtureState("base", { full: true }, all),
    fixtureState("no-text", { full: true, noText: true }, [
      "copy", "copy-link", "review-transfer", "share-image", "select-messages", "save-as-plan", "fork-from-here", "fork", "extra", "extra-second",
    ], { disabled: disabledWithoutText }),
  ],
  [
    fixtureState("playing", { full: true, playing: true, pinned: true }, all),
    fixtureState("review", { full: true, review: true, pinned: true, pinPending: true }, [
      "copy", "copy-link", "review-transfer", "share-image", "select-messages", "tts", "pin-context", "extra", "extra-second",
    ], { disabled: ["pin-context"] }),
  ],
  [
    fixtureState("mini", { full: true, mini: true }, ["copy", "copy-link", "select-messages", "save-as-plan", "pin-context"]),
    fixtureState("no-project", { full: true, mini: true, noProject: true }, [
      "copy", "copy-link", "select-messages", "save-as-plan", "pin-context",
    ], { disabled: ["save-as-plan"] }),
    fixtureState("narrow", { full: true, longTooltip: true, omitPointerRows: true }, [
      "copy-link", "review-transfer", "share-image", "select-messages", "tts", "save-as-plan", "extra", "extra-second",
    ], { width: 146 }),
  ],
  [
    fixtureState("plain", {}, ["share-image", "fork-from-here", "fork"]),
    fixtureState("blank-speech", { full: true, review: true, blankSpeech: true, omitPointerRows: true }, [
      "copy-link", "review-transfer", "share-image", "select-messages", "tts", "extra", "extra-second",
    ]),
    fixtureState("copy-declined", { mini: true, copy: "async-declined" }, ["copy"]),
    fixtureState("copy-void", { mini: true, copy: "void" }, ["copy"]),
    fixtureState("empty", { mini: true }, []),
    fixtureState("rtl", { mini: true, copy: "void" }, ["copy"], { direction: "rtl" }),
  ],
];

export const footerSheetStates = footerSheetColumns.flat();

export function footerSheetFixtureParams<Node>(
  props: Settings,
  playing: boolean,
  pinned: boolean | undefined,
  callback: (action: string) => void,
  text: (key: "chat.messageBody.actions.sendImplementationResponse" | "chat.messageBody.actions.askOtherModels" | "chat.messageBody.actions.startNewMultiRun") => string,
  extraIcon: Node,
) {
  const { full, copy = full ? "async-success" : undefined } = props;
  return {
    assistantPlanText: props.blankSpeech ? " \t " : footerSpeechText,
    canUseProjectPlanActions: full === true,
    contextPinPending: props.pinPending,
    contextPinned: pinned,
    currentProjectRef: props.noProject ? null : "project:one",
    extraActions: full ? [
      { id: "extra", label: text("chat.messageBody.actions.askOtherModels"), icon: extraIcon, onSelect: () => callback("extra") },
      { id: "extra-second", label: text("chat.messageBody.actions.startNewMultiRun"), icon: null, onSelect: () => callback("extra-second") },
    ] : undefined,
    handleForkClick: () => callback("fork"),
    handleForkFromHere: () => callback("fork-from-here"),
    handleSaveAsPlanClick: () => callback("save-as-plan"),
    hasCopyableText: !props.noText,
    isFooterTTSPlaying: playing,
    isMiniChatSurface: props.mini ?? false,
    isReviewSessionView: props.review ?? false,
    onCopyFooter: copy ? () => {
      callback("copy");
      if (copy === "void") return;
      return Promise.resolve(copy === "async-success");
    } : undefined,
    onCopyLink: full ? () => callback("copy-link") : undefined,
    onSelectMessages: full ? () => callback("select-messages") : undefined,
    onToggleContextPin: full ? () => callback("pin-context") : undefined,
    playFooterTTS: (value: string) => callback(`tts:play:${value}`),
    reviewTransferAction: full ? {
      tooltip: props.longTooltip ? footerLongLabel : text("chat.messageBody.actions.sendImplementationResponse"),
      onClick: async () => callback("review-transfer"),
    } : undefined,
    shareTurnAsImage: async () => callback("share-image"),
    showMessageTTSButtons: full === true,
    stopFooterTTS: () => callback("tts:stop"),
  };
}
