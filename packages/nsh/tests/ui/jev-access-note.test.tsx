import { describe, expect, test } from "nsh/test";

import { jevAccessNoteStates, settingsInlineLinkState } from "../../src/ui/jev-access-note.states";
import interactions from "../../units/jev-access-note/interactions.json";
import reactDark from "../../units/jev-access-note/react.dark.layout.json";
import reactLight from "../../units/jev-access-note/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactPart } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "jev-access-note";
const inline = settingsInlineLinkState.id;
const openFixture = async (colorScheme: "light" | "dark" = "light") => {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(`id:${inline}`);
  return app;
};

const links = [
  { id: inline, probeName: inline, label: "Fournisseurs de classification" },
  ...jevAccessNoteStates.flatMap(({ id, link }) => link ? [{
    id: `${id}-link`,
    probeName: id,
    label: link === "settings.jevAccess.setUp" ? "Configurer l’accès" : "Fournisseurs de classification",
  }] : []),
];

const keys = new Map([["Tab", "tab"], ["Enter", "return"], ["Space", "space"]]);

describe("JevAccessNote", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every state at React's height and fill in ${scheme}`, async () => {
      const app = await openFixture(scheme);
      const ids = [
        `${inline}-frame`,
        ...jevAccessNoteStates.map(({ id }) => `${id}-frame`),
        ...jevAccessNoteStates.filter(({ props }) => props.available).map(({ id }) => id),
        ...links.map(({ id }) => id),
      ];
      const nodes: (ReferenceNode & { text: string | null })[] = react.nodes;
      for (const id of ids) {
        const [node, ...others] = nodes.filter((candidate) => candidate.testID === id);
        expect({ id, drawn: Boolean(node), others }).toEqual({ id, drawn: true, others: [] });
        expectReactPart(app, node);
      }
      expectHeightsAndFills(app, react, ids);

      const texts = app.texts().map((text) => text.replaceAll("\uFFFC", "").trim());
      const referenceTexts = nodes.filter((node) => ids.includes(node.testID) && node.text);
      expect(referenceTexts).toHaveLength(links.length + jevAccessNoteStates.filter(({ props }) => props.available).length);
      for (const { text } of referenceTexts) expect(texts).toContain(text?.trim());
    });
  }

  test("explains the enterprise restriction without offering setup, and hides an unavailable note", async () => {
    const app = await openFixture();
    expect(app.count("id:jev-access-note-unavailable")).toBe(0);
    expect(app.count("id:jev-access-note-unavailable-link")).toBe(0);
    expect(app.count("id:jev-access-note-enterprise")).toBe(1);
    expect(app.count("id:jev-access-note-enterprise-link")).toBe(0);
    expect(app.texts()).toContain("Nécessite Jev, que le mode entreprise garde désactivé sur ce serveur.");
  });

  test("each action is an enabled, underlined button named by its translated text and calls its handler once", async () => {
    const app = await openFixture();
    for (const { id, label, probeName } of links) {
      const target = `id:${id}`;
      expect(app.accessibility(target)).toMatchObject({ role: "button", name: label, disabled: false });
      expect(app.spanStyle(`${target} >> text:${label}`).underline).toBe(true);
      await app.press(target);
      expect(probeCount(app, probeName)).toBe(1);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openFixture();
      let activated = false;
      for (const step of steps) {
        if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("waitFor" in step && step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          activated = true;
        }
      }
      for (const { probeName } of links) {
        expect(probeCount(app, probeName)).toBe(activated && from === probeName ? 1 : 0);
      }
      if (id === "jev-access-note-setup-focus-visible") {
        await app.keyboard.press("return");
        expect(probeCount(app, from)).toBe(1);
      }
    });
  }
});
