import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { DEFAULT_SIDEBAR_SECTIONS, EMPTY_SIDEBAR_SECTION_FILTER, SIDEBAR_PIN_LISTS_MAX, SIDEBAR_SECTIONS_MAX } from "@/lib/sidebarSections";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import * as m from "@/components/session/sidebar/sections/sectionActions";

// The settings writes go to the server; every request is refused the same way
// in both runtimes, and the cases record the stores. Section and pin list ids
// hold Date.now and a random part, so they are recorded by shape.

switchRuntimeEndpoint({ apiBaseUrl: "https://sections.test", runtimeKey: "section-cases" });

let request;
beforeEach(() => {
  request = spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 503 }));
  useSessionDisplayStore.setState({ sections: [...DEFAULT_SIDEBAR_SECTIONS], pinLists: [], hiddenSections: [], pageOrder: [], hiddenPages: [], sectionsOwner: null });
  m.useSidebarSectionsUiStore.setState({ managerOpen: false, pagesListOpen: false, draft: null, draftIsNew: false, draftMatchCount: null, pinListRequest: null, pinToRequest: null, focus: null });
});
afterEach(() => { request.mockRestore(); });

const ids = new Map();
const shape = (id) => {
  if (!ids.has(id)) ids.set(id, `id${ids.size + 1}`);
  return ids.get(id);
};
const generated = (value) => typeof value === "string" && /^s[0-9a-z]+$/.test(value) && value.length > 8;
const normalize = (value) => JSON.parse(JSON.stringify(value, (key, v) => (generated(v) ? shape(v) : v)));
const ui = () => {
  const s = m.useSidebarSectionsUiStore.getState();
  return normalize({ ...s, pinListRequest: s.pinListRequest ? "held" : null, pinToRequest: s.pinToRequest ? { current: s.pinToRequest.current } : null });
};
const display = () => {
  const s = useSessionDisplayStore.getState();
  return normalize({ sections: s.sections, pinLists: s.pinLists, hiddenSections: s.hiddenSections, pageOrder: s.pageOrder, hiddenPages: s.hiddenPages });
};
const custom = (id, filter = {}) => ({ kind: "custom", id, name: id, grouping: "time", filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, ...filter }, claims: false, hideWhenEmpty: false });

describe("components/session/sidebar/sections/sectionActions", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("the manager, pages list, draft and focus open and close", () => {
    m.openSectionsManager();
    m.openSidebarPagesList();
    expect(ui());
    m.editSection(custom("draft-a"), true);
    m.updateSectionDraft(custom("draft-a", { pins: ["later"] }));
    expect(ui());
    m.discardSectionDraft();
    m.focusSidebarSection("attention");
    expect(ui());
    m.clearSidebarFocus();
    m.clearSidebarFocus();
    m.closeSidebarPagesList();
    m.closeSectionsManager();
    expect(ui());
  });

  test("pin-to asks only when there are pin lists", () => {
    const calls = [];
    m.requestPinTo({ current: null, pin: (list) => calls.push(["pin", list]), unpin: () => calls.push(["unpin"]) });
    m.requestPinTo({ current: "default", pin: (list) => calls.push(["pin", list]), unpin: () => calls.push(["unpin"]) });
    expect([calls, ui().pinToRequest]);
    useSessionDisplayStore.getState().setPinLists([{ id: "later", name: "Later" }]);
    m.requestPinTo({ current: "later", pin: () => calls.push(["pin2"]), unpin: () => calls.push(["unpin2"]) });
    expect([calls, ui().pinToRequest]);
    m.closePinToRequest();
    m.requestNewPinList(() => undefined);
    expect(ui().pinListRequest);
    m.closePinListRequest();
    expect(ui().pinListRequest);
  });

  test("committing drafts adds after Pinned or replaces in place, up to the limit", () => {
    m.editSection(custom("one"), true);
    m.commitSectionDraft();
    m.editSection(custom("two", { pins: ["x"] }), true);
    m.commitSectionDraft();
    m.editSection(custom("one", { folders: ["f"] }), false);
    m.commitSectionDraft();
    m.commitSectionDraft();
    expect([display().sections, ui().draft]);
    expect([m.canAddSidebarSection(useSessionDisplayStore.getState().sections), SIDEBAR_SECTIONS_MAX]);
    const full = Array.from({ length: SIDEBAR_SECTIONS_MAX }, (_, i) => custom(`c${i}`));
    expect([m.canAddSidebarSection(full), m.canAddSidebarSection(full.slice(1))]);
  });

  test("hiding sections and pages, and ordering pages", () => {
    m.setSidebarSectionHidden("chats", true);
    m.setSidebarSectionHidden("work", true);
    m.setSidebarSectionHidden("chats", false);
    m.setSidebarPageHidden("p1", true);
    m.saveSidebarPageOrder(["p2", "p1"]);
    expect(display());
  });

  test("deleting a pin list or folder drops it from section filters, and empty sections go", () => {
    m.saveSidebarSections([...DEFAULT_SIDEBAR_SECTIONS, custom("pins-only", { pins: ["later"] }), custom("pins-and-more", { pins: ["later", "soon"] }), custom("folder", { folders: ["f1"] })]);
    useSessionDisplayStore.getState().setPinLists([{ id: "later", name: "Later" }, { id: "soon", name: "Soon" }]);
    m.deleteSidebarPinList("later");
    expect(display());
    m.removeFolderFromSections("f1");
    m.removeFolderFromSections("none");
    m.setSidebarSectionHidden("pins-and-more", true);
    m.deleteSidebarSection("pins-and-more");
    expect(display());
  });

  test("a new pin list comes with its own section after Pinned", () => {
    const list = m.createPinListWithSection("  Reading  ");
    expect([normalize(list), display()]);
    expect([m.createPinListWithSection("   "), SIDEBAR_PIN_LISTS_MAX]);
  });
});
