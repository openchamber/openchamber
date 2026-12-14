import type { MachineWorkDialogsProps } from "./machine-work-dialogs";

type Request = NonNullable<MachineWorkDialogsProps["open"]>;

export const machineWorkDialogIds = {
  frame: "machine-work-dialogs-frame",
  idle: "machine-work-dialogs-idle",
  project: "machine-work-dialogs-open-project",
  move: "machine-work-dialogs-open-move",
} as const;

export const projectRequest = {
  kind: "use-project",
  directory: "/projects/atlas",
  label: "Atlas",
} satisfies Request;

export const moveRequest = {
  kind: "move-session",
  machineId: "local",
  sessionId: "session-atlas",
  title: "Review the Atlas checkout",
} satisfies Request;

type MachineWorkDialogsState = {
  id: string;
  props: Pick<MachineWorkDialogsProps, "open">;
  width: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  launchers?: boolean;
};

export const machineWorkDialogsStates: readonly MachineWorkDialogsState[] = [
  { id: "machine-work-dialogs", width: 1280, locale: "en", direction: "ltr", props: { open: projectRequest }, launchers: true },
  { id: "machine-work-dialogs-closed", width: 1280, locale: "en", direction: "ltr", props: { open: null }, launchers: true },
  {
    id: "machine-work-dialogs-project-draft",
    width: 1280,
    locale: "en",
    direction: "ltr",
    props: { open: { ...projectRequest, next: { kind: "draft", projectId: "atlas", draftId: 7 } } },
  },
  {
    id: "machine-work-dialogs-project-for-move",
    width: 1280,
    locale: "en",
    direction: "ltr",
    props: { open: { ...projectRequest, machineId: "0123456789ab", next: { kind: "move", sessionId: moveRequest.sessionId, title: moveRequest.title } } },
  },
  { id: "machine-work-dialogs-move-loading", width: 1280, locale: "en", direction: "ltr", props: { open: moveRequest } },
  {
    id: "machine-work-dialogs-move-remote-source",
    width: 1280,
    locale: "en",
    direction: "ltr",
    props: { open: { ...moveRequest, machineId: "0123456789ab", source: "9876543210ab" } },
  },
  {
    id: "machine-work-dialogs-narrow",
    width: 354,
    locale: "en",
    direction: "ltr",
    props: { open: { ...moveRequest, source: null, title: "Review the Atlas checkout and confirm that the documentation changes are ready to hand over" } },
  },
  {
    id: "machine-work-dialogs-rtl",
    width: 1280,
    locale: "ar",
    direction: "rtl",
    props: { open: { ...projectRequest, label: "مشروع مراجعة مسارات المزامنة والإعدادات على أجهزة الفريق" } },
  },
];

export function machineWorkDialogsState(id?: string) {
  return machineWorkDialogsStates.find((state) => state.id === id) ?? machineWorkDialogsStates[0];
}

export function machineWorkDialogsFrameId(state: MachineWorkDialogsState, open: boolean) {
  if (state.launchers) {
    if (!open) return machineWorkDialogIds.idle;
    if (!state.props.open) return machineWorkDialogIds.frame;
  }
  return `${state.id}-frame`;
}
