import type { RemoteSessionRef } from "@/lib/sessionFolders/remoteSessions";
import type { Session } from "@/lib/opencode/model";
import type { NodeReach } from "@/lib/locations/nodes-store";

export type RemoteSessionRowFixtureMachine = { id: string; name: string; serverId: string; reach: NodeReach };

export type RemoteSessionRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  remote: RemoteSessionRef;
  depth: number;
  mixed: boolean;
  machine: RemoteSessionRowFixtureMachine | null;
  cachedTitle?: string;
  selected?: boolean;
  renderRow?: boolean;
  archivedChild?: boolean;
  disconnectOnOpen?: boolean;
};

const machine = (index: number, name: string, reach: NodeReach): RemoteSessionRowFixtureMachine => ({
  id: `0123456789${index.toString(16).padStart(2, "0")}`,
  name,
  serverId: `remote-session-row-server-${index}`,
  reach,
});

const remote = (index: number, title: string, server: RemoteSessionRowFixtureMachine | null, machineName: string): RemoteSessionRef => ({
  id: `ses_remote_${index}`,
  title,
  machineName,
  serverId: server?.serverId ?? `remote-session-row-unknown-${index}`,
  pin: null,
});

const laptop = machine(1, "Laptop", "online");
const studio = machine(2, "Studio Mac", "unreachable");
const selectedMachine = machine(3, "Build box", "online");
const cachedMachine = machine(4, "Linux VM", "online");
const nestedMachine = machine(5, "Laptop", "online");
const longMachine = machine(6, "Робоча станція в офісі на третьому поверсі", "needs_update");
const narrowMachine = machine(7, "Windows laptop", "refused");
const rtlMachine = machine(8, "حاسوب المكتب", "unreachable");
const rtlOnlineMachine = machine(9, "Laptop", "online");
const renderedMachine = machine(10, "Linux VM", "online");
const offlineCachedMachine = machine(11, "Linux VM", "unreachable");
const archivedMachine = machine(12, "Build box", "unreachable");
const unnamedMachine = machine(13, "", "checking");

export const remoteSessionRowMenuItems = ["rename", "pin", "markDone", "archive", "delete"] as const;

export const remoteSessionRowStates: readonly RemoteSessionRowState[] = [
  { id: "remote-session-row-online", width: 320, direction: "ltr", remote: remote(1, "Fix the sidebar sync", laptop, "Old laptop name"), depth: 0, mixed: false, machine: laptop, cachedTitle: "" },
  { id: "remote-session-row-offline", width: 320, direction: "ltr", remote: remote(2, "Release notes", studio, studio.name), depth: 0, mixed: false, machine: studio },
  { id: "remote-session-row-unknown-machine", width: 320, direction: "ltr", remote: remote(3, "Port the composer", null, "Old desktop"), depth: 0, mixed: false, machine: null },
  { id: "remote-session-row-selected", width: 320, direction: "ltr", remote: remote(4, "Review the gate", selectedMachine, selectedMachine.name), depth: 0, mixed: false, machine: selectedMachine, selected: true },
  { id: "remote-session-row-cached", width: 320, direction: "ltr", remote: remote(5, "Reported title", cachedMachine, cachedMachine.name), depth: 0, mixed: true, machine: cachedMachine, cachedTitle: "Latest cached title", disconnectOnOpen: true },
  { id: "remote-session-row-nested", width: 320, direction: "ltr", remote: remote(6, "Subtask on the laptop", nestedMachine, nestedMachine.name), depth: 2, mixed: false, machine: nestedMachine },
  {
    id: "remote-session-row-long",
    width: 320,
    direction: "ltr",
    remote: remote(7, "Перенести бічну панель на нативну оболонку й перевірити кожен стан рядка сесії на віддаленій машині", longMachine, longMachine.name),
    depth: 0,
    mixed: false,
    machine: longMachine,
  },
  { id: "remote-session-row-narrow", width: 160, direction: "ltr", remote: remote(8, "Investigate the flaky upload test", narrowMachine, narrowMachine.name), depth: 1, mixed: false, machine: narrowMachine },
  { id: "remote-session-row-rtl", width: 320, direction: "rtl", remote: remote(9, "مراجعة الشريط الجانبي", rtlMachine, rtlMachine.name), depth: 1, mixed: false, machine: rtlMachine },
  { id: "remote-session-row-rtl-online", width: 320, direction: "rtl", remote: remote(10, "Fix the sidebar sync", rtlOnlineMachine, rtlOnlineMachine.name), depth: 0, mixed: false, machine: rtlOnlineMachine },
  { id: "remote-session-row-rendered", width: 320, direction: "ltr", remote: remote(11, "Reported title", renderedMachine, renderedMachine.name), depth: 0, mixed: false, machine: renderedMachine, cachedTitle: "Rendered as a session row", renderRow: true },
  { id: "remote-session-row-cached-offline", width: 320, direction: "ltr", remote: remote(12, "Reported title", offlineCachedMachine, offlineCachedMachine.name), depth: 0, mixed: true, machine: offlineCachedMachine, cachedTitle: "Latest cached title" },
  { id: "remote-session-row-rendered-child", width: 320, direction: "ltr", remote: remote(13, "Reported child title", archivedMachine, archivedMachine.name), depth: 2, mixed: true, machine: archivedMachine, cachedTitle: "Archived child session", archivedChild: true, renderRow: true },
  { id: "remote-session-row-renderer-without-cache", width: 320, direction: "ltr", remote: remote(14, "No cached session", unnamedMachine, "Reported desktop"), depth: 0, mixed: false, machine: unnamedMachine, renderRow: true },
  { id: "remote-session-row-no-server", width: 320, direction: "ltr", remote: { ...remote(15, "Session without a server", null, "Old desktop"), serverId: null }, depth: 0, mixed: false, machine: null },
];

export const remoteSessionRowDirectory = (state: RemoteSessionRowState): string | null =>
  state.machine ? `/nodes/${state.machine.id}/project` : null;

export const remoteSessionRowCached = (state: RemoteSessionRowState): Session | null => {
  const directory = remoteSessionRowDirectory(state);
  if (state.cachedTitle === undefined || !directory) return null;
  return {
    id: state.remote.id,
    directory,
    title: state.cachedTitle,
    parentID: state.archivedChild ? "ses_parent" : undefined,
    projectID: "project",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: state.archivedChild ? { created: 1, updated: 1, archived: 2 } : { created: 1, updated: 1 },
  };
};
