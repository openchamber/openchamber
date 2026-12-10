import { followFilesystemHome } from "../../../src/sources/filesystem-home";
import { effect, host, signal, Storage } from "nsh";
import { Data, Transcript } from "openchamber-native";
import { z } from "zod";

import { directoryAction, followDirectoryActions } from "../../../src/chat/contracts/directory-action";
import { livePermissionActions, pendingPermissions } from "../../../src/chat/contracts/permission";
import { sessionProjectMark } from "../../../src/chat/contracts/project-icon";
import { status } from "../../../src/sources/desktop-data";

const replayParameter = z.string().refine(value => value.trim().length > 0);
function param(key: string): string | undefined {
  const value = host.params[key];
  if (value == null) return undefined;
  const parsed = replayParameter.safeParse(value);
  if (!parsed.success) throw new Error(`Invalid replay parameter: ${key}`);
  return parsed.data;
}

const server = param("server");
const projectDirectory = param("project");
const session = param("permissionSession");
const request = param("permissionID");
if ([server, projectDirectory, session, request].some(Boolean)) {
  if (!server || !projectDirectory || !session || !request) throw new Error("Incomplete connected contracts fixture");
  Data.connect(server, projectDirectory);
}

const directory = () => projectDirectory ?? String(host.params.fixtures);
const project = sessionProjectMark(directory, () => null, () => "dark", () => "#ffffff");
const permission = livePermissionActions();
followDirectoryActions();
followFilesystemHome();

effect(() => {
  project();
});
effect(() => {
  const action = directoryAction(directory());
  effect(() => { action.active(); });
});
effect(() => {
  for (const ask of pendingPermissions().items) permission(ask.session, ask.id);
});

if (server && projectDirectory && session && request) {
  let opened = false;
  effect(() => {
    if (!opened && status().state === "open") {
      opened = true;
      Data.openSession(session);
    }
  });

  const action = directoryAction(projectDirectory);
  const streamStarted = signal(false);
  let ready = false;
  let replied = false;
  let removed = false;
  let tabExited = false;
  Transcript.subscribe(changes => {
    if (changes.some(change => change.kind === "busy" && change.busy)) streamStarted.set(true);
  });
  effect(() => {
    const state = permission(session, request);
    const active = action.active();
    if (!ready && active && state && !state.disabled) {
      ready = true;
      void Storage.setItem("contracts-stand-ready", "yes");
    }
    if (!streamStarted() || !ready) return;
    if (replied && !state && !removed) {
      removed = true;
      void Storage.setItem("contracts-permission-removed", "yes");
    }
    if (!active && !tabExited) {
      tabExited = true;
      void Storage.setItem("contracts-action-exited", "yes");
    }
    if (replied || !state || state.disabled) return;
    replied = true;
    void Promise.allSettled([state.respond("once"), state.respond("once")]).then(([first, duplicate]) => {
      const blocked = duplicate.status === "rejected" && String(duplicate.reason).includes("Permission response is unavailable");
      void Storage.setItem("contracts-permission-reply", first.status === "fulfilled" && blocked ? "once;duplicate-blocked" : "failed");
    });
  });
}
