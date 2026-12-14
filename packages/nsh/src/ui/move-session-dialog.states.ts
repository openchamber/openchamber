import type { Session } from "@/lib/opencode/model";
import type { MoveSessionDialogProps } from "./move-session-dialog";

type MoveDialogState = {
  id: string;
  open: boolean;
  projects: NonNullable<MoveSessionDialogProps["projectsInSidebarOrder"]>;
  isVSCode?: boolean;
  rtl?: boolean;
  choosing?: boolean;
};

export const MOVE_HOME = "/home/fixture";
export const MOVE_SOURCE = `${MOVE_HOME}/projects/source`;
export const MOVE_TARGET = `${MOVE_HOME}/projects/destination`;

const current = { id: "source", path: MOVE_SOURCE, displayName: "source", displayPath: "~/projects/source" };
const destination = { id: "destination", path: MOVE_TARGET, displayName: "Destination", displayPath: "~/projects/destination" };
const longProject = {
  id: "long",
  path: `${MOVE_HOME}/projects/very-long-project-directory-with-additional-nested-folders`,
  displayName: "اسم مشروع طويل لاختبار عرض قائمة اختيار المجلد",
  displayPath: "~/projects/very-long-project-directory-with-additional-nested-folders",
};

export const moveSessionDialogStates: readonly MoveDialogState[] = [
  { id: "move", open: true, projects: [current, destination] },
  { id: "closed", open: false, projects: [current, destination] },
  { id: "empty", open: true, projects: [] },
  { id: "vscode", open: true, projects: [current, destination], isVSCode: true },
  { id: "vscode-empty", open: true, projects: [], isVSCode: true },
  { id: "narrow-rtl", open: true, projects: [current, longProject], rtl: true },
  { id: "choose-folder", open: true, projects: [current, destination], choosing: true },
];

export function moveDialogCase(id: string) {
  return moveSessionDialogStates.find((state) => state.id === id) ?? moveSessionDialogStates[0];
}

export function moveDialogSession(id: string, directory: string, parentID?: string): Session {
  return {
    id, directory, title: id, projectID: "source", parentID,
    time: { created: 1, updated: 1 },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  };
}
