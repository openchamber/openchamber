import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { contributorDestinationDialogStates } from "../../src/ui/contributor-destination-dialog.states";
import interactions from "../../units/contributor-destination-dialog/interactions.json";
import reactDark from "../../units/contributor-destination-dialog/react.dark.layout.json";
import reactLight from "../../units/contributor-destination-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const [base, closed, empty, narrow, rtl, overflow] = contributorDestinationDialogStates;
const popup = `id:${base.id}`;
const labels = ["Contributor fork", "Your fork", "This repository", "Other remote"];

function openState({ id, width, height }: (typeof contributorDestinationDialogStates)[number]) {
  return openUnit(id, { width, height });
}

async function expectSelection(app: App, name: string | null) {
  await app.waitFor(popup, { state: "gone" });
  expect(probeCount(app, `${base.id}:onSelect`)).toBe(1);
  expect(probeCount(app, name === null ? `${base.id}:cancelled` : `${base.id}:selection:${name}`)).toBe(1);
}

describe("ContributorDestinationDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights and fills in ${scheme}`, async () => {
      const app = await openUnit(base.id, { width: base.width, height: base.height, colorScheme: scheme });
      expect(app.shows(popup)).toBe(true);
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts and names each button with its distinct classification", async () => {
    const app = await openState(base);
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.testID !== base.id && node.text) expect(texts).toContain(node.text);
    }
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Publish",
      description: "Where should this branch go?",
    });
    expect(app.accessibility(`id:${base.id}-cancel`)).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close" });
    base.props.candidates.forEach(({ remote }, index) => {
      expect(app.accessibility(`id:${base.id}-remote-${index}`)).toMatchObject({
        role: "button", name: `${remote.name} ${labels[index]}`, disabled: false,
      });
    });
  });

  for (const { id, from, steps } of interactions) {
    test(`plays ${id}`, async () => {
      const app = await openUnit(from, { width: base.width, height: base.height, colorScheme: "light" });
      for (const step of steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
        else await expectHoverFill(app, reactLight, step.hover);
      }
      if (id.endsWith("-hover")) {
        expect(app.shows(popup)).toBe(true);
        expect(probeCount(app, `${base.id}:onSelect`)).toBe(0);
      } else {
        await expectSelection(app, id.endsWith("-selected") ? "origin" : null);
      }
    });
  }

  for (const [index, { remote }] of base.props.candidates.entries()) {
    if (index === 0) continue;
    test(`pressing ${remote.name} returns its name once`, async () => {
      const app = await openState(base);
      await app.press(`id:${base.id}-remote-${index}`);
      await expectSelection(app, remote.name);
    });
  }

  test("the close button dismisses once", async () => {
    const app = await openState(base);
    await app.press("label:Close");
    await expectSelection(app, null);
  });

  test("the backdrop dismisses once", async () => {
    const app = await openState(base);
    await app.press(`id:${base.id}-backdrop`, { position: { x: 8, y: 8 } });
    await expectSelection(app, null);
  });

  test("null is closed and Escape reports no selection", async () => {
    const app = await openState(closed);
    await app.keyboard.press("escape");
    expect(app.accessibility("role:dialog")).toBeNull();
    expect(probeCount(app, `${closed.id}:onSelect`)).toBe(0);
  });

  test("an empty array opens the chooser with cancellation still available", async () => {
    const app = await openState(empty);
    expect(app.shows(`id:${empty.id}`)).toBe(true);
    expect(app.count(`id:${empty.id}-remote-0`)).toBe(0);
    await app.press(`id:${empty.id}-cancel`);
    await app.waitFor(`id:${empty.id}`, { state: "gone" });
    expect(probeCount(app, `${empty.id}:onSelect`)).toBe(1);
    expect(probeCount(app, `${empty.id}:cancelled`)).toBe(1);
  });

  test("a narrow chooser keeps the long name on one line and preserves its full accessible name", async () => {
    const app = await openState(narrow);
    const row = `id:${narrow.id}-remote-0`;
    expect(app.layout(`id:${narrow.id}`)?.width).toBe(narrow.width - 32);
    expect(app.layout(row)?.height).toBe(28);
    expect(app.accessibility(row)?.name).toBe(`${narrow.props.candidates[0].remote.name} ${labels[0]}`);
  });

  test("Arabic translates the chooser and mirrors the destination row", async () => {
    const app = await openState(rtl);
    await app.waitFor(`id:${rtl.id}`);
    expect(app.accessibility("role:dialog")?.name).toBe("نشر");
    const name = app.layout(`id:${rtl.id}-remote-0-name`);
    const classification = app.layout(`id:${rtl.id}-remote-0-classification`);
    expect(name !== null && classification !== null && name.x > classification.x).toBe(true);
  });

  test("a short window can scroll to the last destination and select it", async () => {
    const app = await openState(overflow);
    await app.scroll(`id:${overflow.id}`, 240);
    await app.press(`id:${overflow.id}-remote-3`);
    await app.waitFor(`id:${overflow.id}`, { state: "gone" });
    expect(probeCount(app, `${overflow.id}:onSelect`)).toBe(1);
    expect(probeCount(app, `${overflow.id}:selection:mirror`)).toBe(1);
  });
});
