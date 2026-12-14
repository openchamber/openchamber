import { describe, expect, test } from "nsh/test";

import { pickRowTooltipPlacement, useModelPickerSectionRail } from "../../../../src/ported/components/model-picker/useModelPickerSectionRail";
import { createElement } from "../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../src/state/hooks/roots";

describe("pickRowTooltipPlacement", () => {
  const ltr = (left: number, right: number) => ({ left, right, rightToLeft: false });

  test("prefers the right side, then the left, and gives up without room on either", () => {
    expect(pickRowTooltipPlacement(null, false, 1400)).toBeNull();
    expect(pickRowTooltipPlacement(ltr(400, 700), false, 1400)).toEqual({ side: "right", offset: 20 });
    expect(pickRowTooltipPlacement(ltr(400, 1100), false, 1400)).toEqual({ side: "left", offset: 20 });
    expect(pickRowTooltipPlacement(ltr(300, 1100), false, 1400)).toBeNull();
  });

  test("the start rail adds room on its own side: left in LTR, right in RTL", () => {
    expect(pickRowTooltipPlacement(ltr(363, 1100), true, 1400)).toBeNull();
    expect(pickRowTooltipPlacement(ltr(384, 1100), true, 1400)).toEqual({ side: "left", offset: 64 });
    expect(pickRowTooltipPlacement({ left: 400, right: 1010, rightToLeft: true }, true, 1400)).toEqual({ side: "right", offset: 64 });
    expect(pickRowTooltipPlacement({ left: 400, right: 1060, rightToLeft: true }, true, 1400)).toEqual({ side: "left", offset: 20 });
  });
});

type Row =
  | { kind: "header"; sectionKey: string; group: { label: string }; providerId?: string }
  | { kind: "model"; navIndex: number }
  | { kind: "empty" };

const rows: Row[] = [
  { kind: "header", sectionKey: "favorites", group: { label: "Favorites" } },
  { kind: "model", navIndex: 0 },
  { kind: "header", sectionKey: "openai", group: { label: "OpenAI" }, providerId: "openai" },
  { kind: "empty" },
  { kind: "model", navIndex: 1 },
  { kind: "header", sectionKey: "zai", group: { label: "Z.AI" }, providerId: "zai" },
  { kind: "model", navIndex: 2 },
];
const virtualItems = rows.map((_, index) => ({ index, end: (index + 1) * 30 }));

type Input = {
  scrollOffset: number;
  searchQuery: string;
  collapsed: readonly string[];
  sectionRail: boolean;
  stickyHeaders: boolean;
  includeNotSelected: boolean;
};

type Calls = { toggled: string[]; scrolled: number[]; selected: number[] };

async function mount(initial: Partial<Input> = {}) {
  const calls: Calls = { toggled: [], scrolled: [], selected: [] };
  let input: Input = { scrollOffset: 0, searchQuery: "", collapsed: [], sectionRail: true, stickyHeaders: true, includeNotSelected: false, ...initial };
  let result: ReturnType<typeof useModelPickerSectionRail> | null = null;
  const root = createHookRoot(null, null);
  const Probe = () => {
    result = useModelPickerSectionRail({
      rows,
      virtualItems: input.scrollOffset < 0 ? [] : virtualItems,
      scrollOffset: input.scrollOffset,
      scrollMargin: 0,
      includeNotSelected: input.includeNotSelected,
      stickyHeaders: input.stickyHeaders,
      sectionRail: input.sectionRail,
      searchQuery: input.searchQuery,
      isSectionCollapsed: (key) => input.collapsed.includes(key),
      toggleSection: (key) => { calls.toggled.push(key); },
      scrollToRow: (index) => { calls.scrolled.push(index); },
      selectNavIndex: (index) => { calls.selected.push(index); },
    });
    return null;
  };
  const render = () => act(() => root.render(createElement(Probe, {})));
  await render();
  return {
    calls,
    update: (next: Partial<Input>) => { input = { ...input, ...next }; return render(); },
    rail: () => {
      if (!result) throw new Error("useModelPickerSectionRail has not rendered");
      return result;
    },
  };
}

describe("useModelPickerSectionRail", () => {
  test("lists each header as a section with its row and provider", async () => {
    const h = await mount();
    expect(h.rail().sections).toEqual([
      { sectionKey: "favorites", label: "Favorites", rowIndex: 0, providerId: undefined },
      { sectionKey: "openai", label: "OpenAI", rowIndex: 2, providerId: "openai" },
      { sectionKey: "zai", label: "Z.AI", rowIndex: 5, providerId: "zai" },
    ]);
  });

  test("the section of the first row on screen is stuck and active", async () => {
    const h = await mount({ scrollOffset: 100 });
    expect(h.rail().stuckSectionKey).toBe("openai");
    expect(h.rail().activeSectionKey).toBe("openai");
    await h.update({ stickyHeaders: false });
    expect(h.rail().stuckSectionKey).toBeNull();
    expect(h.rail().activeSectionKey).toBe("openai");
  });

  test("without rows on screen the first header is active unless the list includes unselected models", async () => {
    const h = await mount({ scrollOffset: -1 });
    expect(h.rail().activeSectionKey).toBe("favorites");
    await h.update({ includeNotSelected: true });
    expect(h.rail().activeSectionKey).toBeNull();
  });

  test("jumping expands a collapsed section, scrolls to its header and selects its first model", async () => {
    const h = await mount({ collapsed: ["openai"] });
    h.rail().jumpToSection("openai");
    expect(h.calls).toEqual({ toggled: ["openai"], scrolled: [2], selected: [1] });
    h.rail().jumpToSection("missing");
    expect(h.calls.scrolled).toEqual([2]);
  });

  test("the jumped-to section stays active while the query is the same, and clears on a new query or clearPinned", async () => {
    const h = await mount();
    await act(() => h.rail().jumpToSection("zai"));
    expect(h.rail().activeSectionKey).toBe("zai");
    await h.update({ searchQuery: "gpt" });
    expect(h.rail().activeSectionKey).toBe("favorites");
    await h.update({ searchQuery: "" });
    expect(h.rail().activeSectionKey).toBe("zai");
    await act(() => h.rail().clearPinned());
    expect(h.rail().activeSectionKey).toBe("favorites");
  });

  test("without the rail there are no sections and no active section", async () => {
    const h = await mount({ sectionRail: false, scrollOffset: 100 });
    expect(h.rail().sections).toEqual([]);
    expect(h.rail().activeSectionKey).toBeNull();
    expect(h.rail().stuckSectionKey).toBe("openai");
  });
});
