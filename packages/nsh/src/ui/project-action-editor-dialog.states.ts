import type { DesktopSshInstances, ProjectActionEditorTarget } from "./project-action-editor-dialog";

export const PROJECT_ACTION_EDITOR_ID = "project-action-editor";

export const projectActionEditorSshInstances: DesktopSshInstances = [
  {
    id: "devbox",
    nickname: "Dev box",
    sshCommand: "ssh dev@devbox.local",
    connectionTimeoutSec: 30,
    remoteOpenchamber: { mode: "managed", keepRunning: true, bindHost: "127.0.0.1", installMethod: "auto", uploadBundleOverSsh: false },
    localForward: { bindHost: "127.0.0.1" },
    auth: {},
    portForwards: [{ id: "web", enabled: true, type: "local", localHost: "127.0.0.1", localPort: 5173, remoteHost: "127.0.0.1", remotePort: 5173 }],
  },
];

export type ProjectActionEditorState = {
  id: string;
  direction: "ltr" | "rtl";
  canShare: boolean;
  target: ProjectActionEditorTarget;
  nshOnly?: { isMobile?: boolean; isDesktopShellApp?: boolean };
};

const edited = {
  id: "dev-server",
  name: "Dev server",
  command: "bun run dev --host 0.0.0.0 --port 5173",
  icon: "rocket",
  runIn: "parent" as const,
  platforms: ["macos" as const],
  autoOpenUrl: true,
  openUrl: "http://localhost:5173",
};

const long = {
  id: "long",
  name: "Rebuild every package, run the full behavior net and publish the preview to the staging bucket",
  command:
    "bun install --frozen-lockfile && bun run build && bun run test:behavior --reporter=dot && aws s3 sync packages/web/dist s3://openchamber-staging-preview/${BRANCH} --delete --cache-control max-age=60",
  icon: "deploy",
};

export const projectActionEditorStates: readonly ProjectActionEditorState[] = [
  { id: "project-action-editor-dialog-new", direction: "ltr", canShare: true, target: { action: null, source: "personal" } },
  { id: "project-action-editor-dialog-edit-shared", direction: "ltr", canShare: true, target: { action: edited, source: "shared" } },
  { id: "project-action-editor-dialog-edit-personal-no-share", direction: "ltr", canShare: false, target: { action: { ...edited, autoOpenUrl: undefined, openUrl: undefined }, source: "personal" } },
  { id: "project-action-editor-dialog-shared-unavailable", direction: "ltr", canShare: false, target: { action: edited, source: "shared" } },
  { id: "project-action-editor-dialog-long", direction: "ltr", canShare: true, target: { action: long, source: "personal" } },
  { id: "project-action-editor-dialog-rtl", direction: "rtl", canShare: true, target: { action: edited, source: "shared" } },
  { id: "project-action-editor-dialog-mobile", direction: "ltr", canShare: true, target: { action: edited, source: "personal" }, nshOnly: { isMobile: true } },
  { id: "project-action-editor-dialog-desktop-ssh", direction: "ltr", canShare: true, target: { action: { ...edited, desktopOpenSshForward: undefined }, source: "personal" }, nshOnly: { isDesktopShellApp: true } },
];

export const projectActionEditorState = (name: string | null | undefined): ProjectActionEditorState =>
  projectActionEditorStates.find((state) => state.id === name) ?? projectActionEditorStates[0];
