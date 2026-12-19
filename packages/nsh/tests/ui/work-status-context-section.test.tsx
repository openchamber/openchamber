import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { workStatusContextSectionStates } from "../../src/ui/work-status-context-section.states";
import reactDark from "../../units/work-status-context-section/react.dark.layout.json";
import reactLight from "../../units/work-status-context-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = workStatusContextSectionStates.flatMap((state) => [
  state.id,
  `${state.id}-frame`,
  ...state.linked.flatMap((_entry, index) => [`${state.id}-linked-${index}`, `${state.id}-linked-${index}-unlink`]),
  ...state.knowledge.notes.flatMap((_note, index) => [`${state.id}-note-${index}`, `${state.id}-note-${index}-unpin`]),
  ...state.knowledge.plans.flatMap((_plan, index) => [`${state.id}-pinned-plan-${index}`, `${state.id}-pinned-plan-${index}-unpin`]),
  ...state.loadedSkills.map((_skill, index) => `${state.id}-skill-${index}`),
  `${state.id}-memory`,
  `${state.id}-skills`,
  `${state.id}-mcp`,
]);

describe("WorkStatusContextSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("work-status-context-section", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("work-status-context-section");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("with no context sources the section is not drawn", async () => {
    const app = await openUnit("work-status-context-section");
    expect(app.count("id:context-empty")).toBe(0);
    expect(app.layout("id:context-empty-frame")?.height).toBe(0);
  });

  test("every linked row offers a remove control that unlinks that thread once", async () => {
    const app = await openUnit("work-status-context-section");
    const unlink = app.accessibility("id:context-linked-linked-0-unlink");
    expect({ role: unlink?.role, label: unlink?.label }).toEqual({ role: "button", label: t("chat.workStatus.linkedIssues.unlink") });
    expect(app.count("id:context-linked-linked-1-unlink")).toBe(1);
    await app.press("id:context-linked-linked-0-unlink");
    expect(probeCount(app, "context-linked-unlink")).toBe(1);
    expect(probeCount(app, "context-linked-open-linked")).toBe(0);
  });

  test("a linked row names its reference and title, and opens the thread once", async () => {
    const app = await openUnit("work-status-context-section");
    const texts = app.texts().join("\n");
    expect(texts).toContain("#12 · Rail badge count");
    expect(texts).toContain("ENG-7 · Broken login");
    expect(app.count(`label:${t("chat.workStatus.linkedIssues.openTrackerItem", { identifier: "ENG-7", provider: "Linear" })}`)).toBe(2);
    await app.press(`id:context-linked >> label:${t("chat.workStatus.linkedIssues.openGuest", { id: "#12" })}`);
    expect(probeCount(app, "context-linked-open-linked")).toBe(1);
  });

  test("the summary counts the linked issues", async () => {
    const app = await openUnit("work-status-context-section");
    expect(app.texts()).toContain(t("chat.workStatus.breakdown.issueCountPlural", { count: 2 }));
  });

  test("loaded skills are listed and each opens once", async () => {
    const app = await openUnit("work-status-context-section");
    expect(app.count(`label:${t("chat.workStatus.loadedSkills.open", { name: "demo" })}`)).toBe(1);
    await app.press(`label:${t("chat.workStatus.loadedSkills.open", { name: "opencode" })}`);
    expect(probeCount(app, "context-skills-open-skill")).toBe(1);
  });

  test("pinned knowledge shows its first line, memory and an unpin control per item", async () => {
    const app = await openUnit("work-status-context-section");
    const texts = app.texts();
    expect(texts).toContain("Keep the badge in sync with the archive");
    expect(texts.join("\n")).not.toContain("Second line is not shown");
    expect(texts).toContain(t("chat.workStatus.breakdown.pinnedKnowledgePlural", { count: 2 }));
    const unpin = app.accessibility("id:context-pinned-note-0-unpin");
    expect({ role: unpin?.role, label: unpin?.label }).toEqual({ role: "button", label: t("chat.workStatus.breakdown.unpin") });
    await app.press("id:context-pinned-note-0-unpin");
    await app.press("id:context-pinned-pinned-plan-0-unpin");
    expect(probeCount(app, "context-pinned-unpin-note")).toBe(1);
    expect(probeCount(app, "context-pinned-unpin-plan")).toBe(1);
    expect(app.count("id:context-pinned-memory")).toBe(1);
  });
});
