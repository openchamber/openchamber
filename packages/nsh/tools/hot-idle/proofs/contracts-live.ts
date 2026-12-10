import { followFilesystemHome } from "../../../src/sources/filesystem-home";
import { effect, host } from "nsh";

import { directoryAction, followDirectoryActions } from "../../../src/chat/contracts/directory-action";
import { livePermissionActions, pendingPermissions } from "../../../src/chat/contracts/permission";
import { sessionProjectMark } from "../../../src/chat/contracts/project-icon";
import { status } from "../../../src/sources/desktop-data";

// The replay uses a recorded directory when no server is connected.
const directory = () => status().project || String(host.params.fixtures);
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
