import { describe, expect, test } from "bun:test";
import * as m from "@/stores/useModelPickerSectionsStore";

const sections = () => m.useModelPickerSectionsStore.getState().collapsedSections;
const reset = () => m.useModelPickerSectionsStore.setState({ collapsedSections: {} });

describe("stores/useModelPickerSectionsStore", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("toggleSection collapses and expands a section", () => {
    try {
      reset();
      const s = m.useModelPickerSectionsStore.getState();
      s.toggleSection("openai");
      expect(sections());
      s.toggleSection("anthropic");
      s.toggleSection("openai");
      expect(sections());
    } finally {
      reset();
    }
  });

  test("setSectionCollapsed records an explicit open next to the collapsed flag", () => {
    try {
      reset();
      const s = m.useModelPickerSectionsStore.getState();
      s.setSectionCollapsed("recent", true);
      expect(sections());
      s.setSectionCollapsed("recent", false);
      expect(sections());
      s.setSectionCollapsed("recent", true);
      s.toggleSection("recent");
      expect(sections());
      s.toggleSection("open:recent");
      expect(sections());
    } finally {
      reset();
    }
  });
});
