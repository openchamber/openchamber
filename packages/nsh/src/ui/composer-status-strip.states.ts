import type { ComposerStatusStripProps } from "./composer-status-strip";

export type ComposerStatusStripState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<ComposerStatusStripProps, "testID">;
};

type StatusText = {
  agent: string;
  queued: string;
  creating: string;
  worktree: string;
  unavailable: string;
  rtl: string;
};

export function composerStatusStripStates(text: StatusText): readonly ComposerStatusStripState[] {
  return [
    { id: "composer-status-strip-base", width: 320, direction: "ltr", props: { text: text.agent } },
    { id: "composer-status-strip-icon", width: 320, direction: "ltr", props: { icon: "time", text: text.queued } },
    { id: "composer-status-strip-spinning", width: 320, direction: "ltr", props: { spin: true, text: text.creating } },
    { id: "composer-status-strip-spin-over-icon", width: 360, direction: "ltr", props: { icon: "loader-4", spin: true, text: text.worktree } },
    { id: "composer-status-strip-empty", width: 320, direction: "ltr", props: { text: "" } },
    { id: "composer-status-strip-narrow", width: 160, direction: "ltr", props: { icon: "alert", spin: false, text: text.unavailable } },
    { id: "composer-status-strip-rtl", width: 320, direction: "rtl", props: { icon: "time", text: text.rtl } },
  ];
}
