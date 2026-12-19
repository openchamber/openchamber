import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fixtureCommits, integrateCommitsSectionStates } from "../../src/ui/integrate-commits-section.states";
import reactDark from "../../units/integrate-commits-section/react.dark.layout.json";
import reactLight from "../../units/integrate-commits-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "integrate-commits-section";
const id = (part: string) => `id:${unit}-${part}`;
const searchLabel = "Rechercher des branches...";
const openCase = async (name: string, result = "success") => {
  const app = await openUnit(unit, {}, { case: name, result });
  await app.waitUntil(() => app.shows(id(`${name}-target`)));
  return app;
};

describe("IntegrateCommitsSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitUntil(() => app.shows(id(`expanded-commit-${fixtureCommits[0].sha}`)));
      for (const { id } of integrateCommitsSectionStates) {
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
    const app = await openUnit(unit);
    await app.waitUntil(() => app.shows(id(`expanded-commit-${fixtureCommits[0].sha}`)));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("opens the target picker, names the search and options, and persists one selected branch", async () => {
    const app = await openCase("ready");
    const target = id("ready-target");
    const branches = id("ready-branches-root");
    expect(app.accessibility(target)).toMatchObject({ role: "button", name: "Cible main", expanded: false });
    await app.press(target);
    await app.waitUntil(() => app.shows(id("ready-branches-release")));
    expect(app.accessibility(target)?.expanded).toBe(true);
    const accessibility = JSON.stringify(app.accessibility(branches));
    expect(accessibility).toContain('"role":"listbox"');
    expect(accessibility).toContain('"role":"option"');
    expect(accessibility).toContain(`"name":"${searchLabel}"`);
    expect(accessibility).toContain('"name":"release"');
    await app.press(id("ready-branches-release"));
    await app.waitUntil(() => app.accessibility(target)?.expanded === false);
    expect(app.accessibility(target)?.name).toBe("Cible release");
    expect(probeCount(app, `${unit}-ready:target:release`)).toBe(1);
  });

  test("keyboard opens the picker, searches, selects, and dismisses", async () => {
    const app = await openCase("ready");
    const target = id("ready-target");
    const input = `${id("ready-branches-root")} >> label:${searchLabel}`;
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitUntil(() => app.shows(id("ready-branches-work")));
    await app.type(input, "unmatched-branch");
    await app.waitUntil(() => app.shows(id("ready-branches-empty")));
    expect(app.shows(id("ready-branches-main"))).toBe(false);
    await app.clear(input);
    await app.waitUntil(() => app.shows(id("ready-branches-release")));
    await app.keyboard.press("end");
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("return");
    await app.waitUntil(() => app.accessibility(target)?.name === "Cible release");
    expect(probeCount(app, `${unit}-ready:target:release`)).toBe(1);
    await app.press(target);
    await app.waitUntil(() => app.shows(id("ready-branches-main")));
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.accessibility(target)?.expanded === false);
    expect(probeCount(app, `${unit}-ready:target:release`)).toBe(1);
  });

  test("Show all and Show less expand and collapse the same commit rows", async () => {
    const app = await openCase("ready");
    const toggle = id("ready-toggle");
    const sixth = id(`ready-commit-${fixtureCommits[0].sha}`);
    await app.waitUntil(() => app.shows(toggle));
    expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Afficher tout" });
    expect(app.shows(sixth)).toBe(false);
    await app.press(toggle);
    expect(app.shows(sixth)).toBe(true);
    expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Afficher moins" });
    await app.press(toggle);
    expect(app.shows(sixth)).toBe(false);
    expect(probeCount(app, `${unit}-ready:expanded:true`)).toBe(1);
    expect(probeCount(app, `${unit}-ready:expanded:false`)).toBe(1);
  });

  test("one Move press refreshes after a successful operation", async () => {
    const app = await openCase("ready");
    const move = id("ready-move");
    await app.waitUntil(() => app.accessibility(move)?.name === "Se déplacer");
    expect(app.accessibility(move)).toMatchObject({ role: "button", name: "Se déplacer", disabled: false });
    await app.press(move);
    await app.waitUntil(() => app.texts().includes("Aucun commit à déplacer."));
    expect(probeCount(app, `${unit}-ready:move`)).toBe(1);
    expect(probeCount(app, `${unit}-ready:onRefresh`)).toBe(1);
    expect(probeCount(app, `${unit}-ready:onConflict`)).toBe(0);
  });

  for (const result of ["conflict", "busy", "failed"]) {
    test(`a ${result} result restores Move and reports the appropriate callback`, async () => {
      const app = await openCase("ready", result);
      const move = id("ready-move");
      await app.waitUntil(() => app.accessibility(move)?.name === "Se déplacer");
      await app.press(move);
      await app.waitUntil(() => app.accessibility(move)?.name === "Se déplacer");
      expect(probeCount(app, `${unit}-ready:move`)).toBe(1);
      expect(probeCount(app, `${unit}-ready:onRefresh`)).toBe(0);
      expect(probeCount(app, `${unit}-ready:onConflict`)).toBe(result === "conflict" ? 1 : 0);
    });
  }

  for (const [name, label] of [
    ["no-commits", "Se déplacer"], ["conflict", "Se déplacer"], ["checking", "Vérification…"], ["moving", "Déplacement…"],
  ] as const) {
    test(`Move is disabled while ${name}`, async () => {
      const app = await openCase(name);
      const move = id(`${name}-move`);
      await app.waitUntil(() => app.accessibility(move)?.name === label);
      expect(app.accessibility(move)).toMatchObject({ role: "button", name: label, disabled: true });
      await expect(app.press(move)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${unit}-${name}:move`)).toBe(0);
    });
  }
});
