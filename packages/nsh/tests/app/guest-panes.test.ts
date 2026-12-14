import { describe, expect, test } from "nsh/test";

import { machinePluginMode, pluginModeFromId } from "@/lib/surfaces/modes";

import { guestPaneTarget, guestTabsOf, keptGuestPanes, seenGuestTabs } from "../../src/app/context-panel/guest-panes";

const NODE = "a1b2c3d4e5f6";
const local = { id: "tab-local", mode: pluginModeFromId("print-queue") };
const machine = { id: "tab-machine", mode: machinePluginMode(NODE, "print-queue") };
const file = { id: "tab-file", mode: "file" as const };

describe("which pane an extension tab mounts", () => {
  test("a machine's mode goes to that machine's pane, this computer's to the local one, with the same extension id", () => {
    expect(guestPaneTarget(machine.mode)).toEqual({ kind: "machine", nodeId: NODE, guestId: "print-queue" });
    expect(guestPaneTarget(local.mode)).toEqual({ kind: "local", guestId: "print-queue" });
  });

  test("only extension tabs of this zone take part", () => {
    const tabs = guestTabsOf([file, local, machine], (mode) => mode === machine.mode);
    expect(tabs).toEqual([machine]);
  });
});

describe("extension panes kept alive in a context panel zone", () => {
  const tabs = [local, machine];

  test("a pane mounts once its tab is shown and stays mounted, inactive, after another tab is shown or the zone closes", () => {
    let seen = seenGuestTabs(new Set(), tabs, null);
    expect(keptGuestPanes(tabs, seen, null)).toEqual([]);
    seen = seenGuestTabs(seen, tabs, local.id);
    expect(keptGuestPanes(tabs, seen, local.id)).toEqual([{ ...local, active: true }]);
    seen = seenGuestTabs(seen, tabs, machine.id);
    expect(keptGuestPanes(tabs, seen, machine.id)).toEqual([{ ...local, active: false }, { ...machine, active: true }]);
    seen = seenGuestTabs(seen, tabs, null);
    expect(keptGuestPanes(tabs, seen, null)).toEqual([{ ...local, active: false }, { ...machine, active: false }]);
  });

  test("a tab that leaves the list (scope or catalog lost, tab closed) drops its pane, and its return mounts nothing until it is shown again", () => {
    let seen = seenGuestTabs(seenGuestTabs(new Set(), tabs, local.id), tabs, machine.id);
    seen = seenGuestTabs(seen, [local], local.id);
    expect(keptGuestPanes([local], seen, local.id)).toEqual([{ ...local, active: true }]);
    seen = seenGuestTabs(seen, tabs, local.id);
    expect(keptGuestPanes(tabs, seen, local.id)).toEqual([{ ...local, active: true }]);
  });

  test("an unchanged reading keeps the same set, so the zone does not rebuild its panes", () => {
    const seen = seenGuestTabs(new Set(), tabs, local.id);
    expect(seenGuestTabs(seen, tabs, local.id)).toBe(seen);
    expect(seenGuestTabs(seen, tabs, null)).toBe(seen);
  });
});
