export type DraftWelcomeState = { id: string; width: number; height: number; direction: "ltr" | "rtl"; exiting: boolean };

export const DRAFT_PROJECT = { id: "project-openchamber", path: "/home/dev/openchamber", label: "OpenChamber" };

export const draftWelcomeStates: readonly DraftWelcomeState[] = [
  { id: "draft-welcome-project", width: 640, height: 360, direction: "ltr", exiting: false },
  { id: "draft-welcome-exiting", width: 640, height: 360, direction: "ltr", exiting: true },
  { id: "draft-welcome-narrow", width: 280, height: 360, direction: "ltr", exiting: false },
  { id: "draft-welcome-rtl", width: 640, height: 360, direction: "rtl", exiting: false },
];
