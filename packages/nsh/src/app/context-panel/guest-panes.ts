import { isPluginContextPanelMode, machinePluginOf, pluginIdFromMode, type ContextPanelMode, type PluginContextPanelMode } from "@/lib/surfaces/modes";

type Tab = { id: string; mode: ContextPanelMode };
type GuestTab = { id: string; mode: PluginContextPanelMode };

export type KeptGuestPane = GuestTab & { active: boolean };

export type GuestPaneTarget = { kind: "machine"; nodeId: string; guestId: string } | { kind: "local"; guestId: string };

export const guestPaneTarget = (mode: PluginContextPanelMode): GuestPaneTarget => {
  const machine = machinePluginOf(mode);
  return machine ? { kind: "machine", ...machine } : { kind: "local", guestId: pluginIdFromMode(mode) };
};

export const guestTabsOf = (tabs: readonly Tab[], inZone: (mode: PluginContextPanelMode) => boolean): GuestTab[] =>
  tabs.flatMap((tab) => (isPluginContextPanelMode(tab.mode) && inZone(tab.mode) ? [{ id: tab.id, mode: tab.mode }] : []));

export function seenGuestTabs(seen: ReadonlySet<string>, tabs: readonly GuestTab[], shownId: string | null): ReadonlySet<string> {
  const listed = new Set(tabs.map((tab) => tab.id));
  const next = new Set([...seen].filter((id) => listed.has(id)));
  if (shownId !== null && listed.has(shownId)) next.add(shownId);
  return next.size === seen.size && [...next].every((id) => seen.has(id)) ? seen : next;
}

export const keptGuestPanes = (tabs: readonly GuestTab[], seen: ReadonlySet<string>, shownId: string | null): KeptGuestPane[] =>
  tabs.filter((tab) => seen.has(tab.id)).map((tab) => ({ ...tab, active: tab.id === shownId }));
