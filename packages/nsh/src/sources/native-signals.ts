import { Data, Machines, ServerSwitch, Workspace } from "openchamber-native";

export const [
  status, listedSessions, transcript, unreadHistory, inbox, permissions, btwPermissions, btwForms, panelPermissions, panelForms,
  sessionsByDirectory, sessionMetadata, themeRevision, terminalRevision, gitByDirectory, archivedSessions, opencodeProjects,
  machineFeed, serverConnection,
] = await Promise.all([
  Data.status(), Data.sessions(), Data.transcript(), Data.unreadHistory(), Data.inbox(), Data.permissions(),
  Data.sidePermissions(false), Data.sideForms(false), Data.sidePermissions(true), Data.sideForms(true),
  Workspace.sessions(), Workspace.sessionMetadata(), Workspace.themeRevision(), Workspace.terminalRevision(), Workspace.git(), Workspace.archivedSessions(), Workspace.opencodeProjects(),
  Machines.feed(), ServerSwitch.connection(),
]);
