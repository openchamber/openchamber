import type { Session } from "@/lib/opencode/model";

import type { ContextPanelOpenChatButtonProps } from "./context-panel-chat-actions";

export const actionFixtureLocale = "fr";
export const actionLabelKey = "contextPanel.tab.menu.openInMainChat";
export const menuTriggerLabelKey = "layout.mainTab.chat";
export const actionFixtureUnit = "context-panel-chat-actions";

type ActionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: ContextPanelOpenChatButtonProps;
  selection?: "reject" | "superseded" | "later" | "already-selected";
  menu?: "closed" | "open" | "disabled" | "hidden";
};

export const effectiveDirectory = "/work/effective";
export const indexedDirectory = "/work/indexed";
export const explicitDirectory = "/work/explicit";
export const panelDirectory = "/work/panel";

function state(name: string, options: Partial<Omit<ActionState, "id" | "props">> & {
  props?: Partial<ActionState["props"]>;
} = {}): ActionState {
  const id = `${actionFixtureUnit}-${name}`;
  return {
    ...options,
    id,
    width: options.width ?? 320,
    direction: options.direction ?? "ltr",
    props: {
      tab: { id, mode: "chat", dedupeKey: `session:ses_${name}` },
      directoryKey: panelDirectory,
      effectiveDirectory,
      ...options.props,
    },
  };
}

export const contextPanelChatActionsStates = [
  state("base", { menu: "closed" }),
  state("narrow", { width: 96 }),
  state("rtl", { direction: "rtl" }),
  state("hidden", { menu: "hidden", props: { hidden: true } }),
  state("no-tab", { props: { tab: null } }),
  state("undefined-tab", { props: { tab: undefined } }),
  state("other-mode", { props: { tab: { id: "file", mode: "file", dedupeKey: "session:ses_file" } } }),
  state("no-key", { props: { tab: { id: "no-key", mode: "chat" } } }),
  state("other-key", { props: { tab: { id: "other-key", mode: "chat", dedupeKey: "file:notes" } } }),
  state("blank-key", { props: { tab: { id: "blank-key", mode: "chat", dedupeKey: "session:   " } } }),
  state("explicit", {
    props: { tab: { id: `${actionFixtureUnit}-explicit`, mode: "chat", dedupeKey: "session: ses_explicit ", targetDirectory: explicitDirectory } },
  }),
  state("indexed"),
  state("no-directory", { props: { directoryKey: null, effectiveDirectory: undefined } }),
  state("reject", { selection: "reject" }),
  state("superseded", { selection: "superseded" }),
  state("later", { selection: "later" }),
  state("already-selected", { selection: "already-selected" }),
  state("menu-open", { menu: "open" }),
  state("menu-disabled", { menu: "disabled" }),
];

export const baseActionState = contextPanelChatActionsStates[0];

export function actionMenuState(requested: string | undefined) {
  return contextPanelChatActionsStates.find((entry) => entry.menu && entry.id === requested) ?? baseActionState;
}

function actionSession(id: string): Session {
  return {
    id,
    directory: indexedDirectory,
    projectID: "project",
    title: id,
    time: { created: 0, updated: 0 },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  };
}

export const actionSessions = new Map(["ses_indexed", "ses_explicit"].map((id) => [id, actionSession(id)]));

export const menuTriggerID = `${actionFixtureUnit}-menu-trigger`;
export const menuItemID = `${actionFixtureUnit}-menu-item`;

export function menuProps(state: ActionState) {
  return { ...state.props, tab: state.props.tab ?? undefined };
}

export async function selectFixtureSession(id: string | null, setCurrent: (id: string | null) => void) {
  const state = contextPanelChatActionsStates.find((entry) => entry.props.tab?.dedupeKey?.trim() === `session:${id}`);
  if (state?.selection === "reject") throw new Error("Selection failed");
  if (state?.selection === "already-selected") return;
  if (state?.selection === "superseded") {
    setCurrent("ses_other");
    queueMicrotask(() => setCurrent(id));
  } else if (state?.selection === "later") {
    queueMicrotask(() => queueMicrotask(() => setCurrent(id)));
  } else {
    setCurrent(id);
  }
}
