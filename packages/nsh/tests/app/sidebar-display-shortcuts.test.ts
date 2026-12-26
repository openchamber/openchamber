import "../../src/host/install";

import { afterEach, beforeEach, expect, test } from "nsh/test";

import { shortcutRegistry } from "@/lib/shortcuts/registry";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";
import { useUIStore } from "@/stores/useUIStore";

import { registerSidebarDisplayShortcuts } from "../../src/app/sidebar/display-shortcuts";

const press = (id: ShortcutActionId) => shortcutRegistry.getAll(id).map((handler) => handler(new KeyboardEvent("keydown")) !== false);
const display = () => useSessionDisplayStore.getState();
let visible = true;
let stop = () => {};

beforeEach(() => {
  visible = true;
  useUIStore.setState({ sessionWorkEnabled: true });
  useSessionDisplayStore.setState({ showChatsSection: true, showPinnedSection: true, showWorkSection: true, detailedZoneRows: false, sidebarGrouping: "project", projectDisplayMode: "all", projectSortOrder: "manual" });
  stop = registerSidebarDisplayShortcuts(() => visible);
});
afterEach(() => stop());

test("keys given to the sidebar's sections and rows switch them", () => {
  for (const id of ["toggle_chats_section", "toggle_pinned_section", "toggle_work_section", "toggle_detailed_rows"] as const) expect(press(id)).toEqual([true]);
  expect([display().showChatsSection, display().showPinnedSection, display().showWorkSection, display().detailedZoneRows]).toEqual([false, false, false, true]);
});

test("project display and order change by key, but not in a list grouped by time", () => {
  press("toggle_project_display");
  press("cycle_project_sort");
  expect([display().projectDisplayMode, display().projectSortOrder]).toEqual(["single", "a-z"]);
  press("toggle_list_grouping");
  expect(display().sidebarGrouping).toBe("time");
  expect([press("toggle_project_display"), press("cycle_project_sort")]).toEqual([[false], [false]]);
  expect([display().projectDisplayMode, display().projectSortOrder]).toEqual(["single", "a-z"]);
});

test("a hidden sidebar and switched-off work leave the key to others", () => {
  useUIStore.setState({ sessionWorkEnabled: false });
  expect(press("toggle_work_section")).toEqual([false]);
  const before = useSessionMultiSelectStore.getState().enabled;
  visible = false;
  expect([press("toggle_selection_mode"), press("toggle_chats_section")]).toEqual([[false], [false]]);
  expect(useSessionMultiSelectStore.getState().enabled).toBe(before);
  visible = true;
  press("toggle_selection_mode");
  expect(useSessionMultiSelectStore.getState().enabled).toBe(!before);
});
