import { expectReactBox, expectReactPart } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  receivedPageRowStates,
  receivedPagesFeeds,
  receivedPagesListStates,
  receivedPagesMessageStates,
  RECEIVED_PAGES_UNIT,
  refreshedPage,
} from "../../src/ui/received-pages-list.states";
import { PROBE_KEY } from "../../harness/probe";
import interactions from "../../units/received-pages-list/interactions.json";
import reactDark from "../../units/received-pages-list/react.dark.layout.json";
import reactLight from "../../units/received-pages-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const unit = RECEIVED_PAGES_UNIT;
const states = [...receivedPagesMessageStates, ...receivedPagesListStates, ...receivedPageRowStates];
const unopened = `${unit}-populated-unopened`;
const retry = `${unit}-error-retry`;
const warning = "Les clés du compte de l'expéditeur ont changé depuis sa dernière page.";
const rowNames = new Map(Object.entries({
  unopened: "Page partagée pages.example.org Non ouverte",
  waiting: `Budget du trimestre Camille Durand OpenChamber En attente de votre réponse ${warning}`,
  sent: "Résumé du projet Noémie Martin OpenChamber Réponse envoyée",
  locked: "Accès au dossier pages.example.org Verrouillée après des codes PIN erronés",
  expired: "Ordre du jour pages.example.org Expirée",
  "answered-elsewhere": "Dates de livraison pages.example.org Déjà répondue",
  cancelled: "Invitation pages.example.org Retirée par l'expéditeur",
  missing: "Proposition pages.example.org Ce lien ne fonctionne plus",
  "read-only-rtl": "محضر الاجتماع وخطة العمل المفصلة للأسبوع القادم long-shared-pages.example.org Lecture seule",
}));

const rows = [
  ...receivedPagesListStates.flatMap(({ id, feed }) => (receivedPagesFeeds[feed].pages ?? []).map((page) => ({
    id: `${id}-${page.receivedId}`,
    owner: id,
    page,
  }))),
  ...receivedPageRowStates.map(({ id, page }) => ({ id, owner: id, page })),
];

type LayoutNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states: { hover: { background: string | null } };
};

const lockedNarrow = `${unit}-locked-narrow`;
const selector = (id: string) => `id:${id}`;
const openCall = ({ owner, page }: (typeof rows)[number]) =>
  `${owner}:open:${JSON.stringify({ page, title: page.title ?? "Page partagée" })}`;

async function play(app: App, scenario: (typeof interactions)[number]) {
  await app.waitFor(selector(scenario.from));
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step) await app.hover(selector(step.hover));
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

describe("ReceivedPagesList", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws each state with React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
      await app.waitFor("id:fixture");
      const nodes: LayoutNode[] = reference.nodes;
      const ids = [
        ...states.map(({ id }) => `${id}-frame`),
        ...states.filter((state) => !("hidden" in state && state.hidden)).map(({ id }) => id),
        ...rows.map(({ id }) => id),
        retry,
        `${unit}-captioned-list`,
        `${unit}-captioned-caption`,
      ];
      for (const id of new Set(ids)) {
        const expected = nodes.find((node) => node.testID === id);
        if (!expected) throw new Error(`React did not draw ${id}`);
        // Its status wraps in 166 px, and the test host has no fonts to wrap it as React does.
        if (id === lockedNarrow || id === `${lockedNarrow}-frame`) expectReactHeightAroundLines(app, nodes, id, { lines: [16] });
        else expectReactPart(app, expected);
        expectReactBox({ id, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, { id, fill: expected.background });
      }

      const joined = app.texts().join("");
      for (const { text } of nodes) {
        const content = text?.trim();
        if (content) expect(joined).toContain(content);
      }
    });

    for (const scenario of interactions.filter(({ id }) => id.endsWith("-hover"))) {
      test(`${scenario.id} matches React's hover fill (${scheme})`, async () => {
        const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
        const step = scenario.steps[0];
        if (!("hover" in step)) throw new Error("Missing hover target");
        const target = step.hover;
        const expected = reference.nodes.find((node: LayoutNode) => node.testID === target);
        expect(expected?.states.hover.background).toBeTruthy();
        await play(app, scenario);
        expectReactBox({ id: target, hover: app.viewStyle(selector(target))?.backgroundColor ?? null }, {
          id: target, hover: expected?.states.hover.background,
        });
        expect(app.storage()[PROBE_KEY] ?? "").toBe("");
      });
    }
  }

  test("loading, empty, and policy-off states offer no controls; their captioned versions and a captioned error are hidden", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    const messages = {
      loading: "Chargement des pages partagées",
      empty: "Personne ne vous a encore partagé de page.",
      off: "La politique de votre organisation désactive les pages partagées.",
    };
    for (const [state, label] of Object.entries(messages)) {
      expect(app.texts().join("")).toContain(label);
      expect(app.count(`id:${unit}-${state} >> role:button`)).toBe(0);
    }
    for (const state of receivedPagesMessageStates.filter(({ hidden }) => hidden)) {
      expect(app.count(selector(state.id))).toBe(0);
      expect(app.count(`id:${state.id}-frame >> role:button`)).toBe(0);
    }
    expect(app.count(`id:${unit}-stale-retry`)).toBe(0);
  });

  test("each button reports its full label and opens the exact page and resolved title once", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    expect(app.accessibility(selector(retry))).toMatchObject({ role: "button", name: "Réessayer" });
    expect(app.accessibility(`id:${unit}-populated`)).toMatchObject({ role: "list", name: "Pages partagées" });
    expect(app.accessibility(`id:${unit}-captioned-list`)).toMatchObject({ role: "list", name: "Partagées avec vous" });
    expect(app.accessibility(`id:${unit}-captioned-caption`)).toMatchObject({ role: "header", name: "Partagées avec vous", level: 3 });
    for (const row of rows) {
      expect(app.accessibility(selector(row.id))).toMatchObject({ role: "button", name: rowNames.get(row.page.receivedId) });
      expect(app.enabled(selector(row.id))).toBe(true);
      const call = openCall(row);
      const count = probeCount(app, call);
      await app.press(selector(row.id));
      expect(probeCount(app, call)).toBe(count + 1);
    }
    expect(app.storage()[PROBE_KEY]?.split("\n")).toHaveLength(rows.length);
  });

  test("a feed refresh keeps focus on a retained row and opens the updated page", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await app.waitFor(selector(unopened));
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.host.send("received-pages-list:refresh");
    expect(app.accessibility(selector(unopened))?.name).toBe("Planning actualisé pages.example.org Non ouverte");
    await app.keyboard.press("enter");
    const call = openCall({ id: unopened, owner: `${unit}-populated`, page: refreshedPage });
    expect(probeCount(app, call)).toBe(1);
  });

  for (const scenario of interactions.filter(({ id }) => /-(focus|by-(press|enter|space))$/.test(id))) {
    test(scenario.id, async () => {
      const app = await openUnit(unit, { platform: "linux" });
      await play(app, scenario);
      if (scenario.id.endsWith("-focus")) {
        expect(app.storage()[PROBE_KEY] ?? "").toBe("");
        await app.keyboard.press("enter");
      }
      if (scenario.from === `${unit}-error`) {
        await app.waitFor(`id:${unit}-error-recovered`);
        expect(app.count(selector(retry))).toBe(0);
        expect(app.accessibility(`id:${unit}-error-recovered`)?.name).toBe("Compte rendu pages.example.org Non ouverte");
        expect(probeCount(app, `${unit}-error:retry`)).toBe(1);
      } else {
        const row = rows.find(({ id }) => id === unopened);
        expect(row).toBeDefined();
        if (row) expect(probeCount(app, openCall(row))).toBe(1);
      }
    });
  }
});
