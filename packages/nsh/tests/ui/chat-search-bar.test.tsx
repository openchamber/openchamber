import { describe, expect, test } from "nsh/test";

import { chatSearchBarStates } from "../../src/ui/chat-search-bar.states";
import interactions from "../../units/chat-search-bar/interactions.json";
import reactDark from "../../units/chat-search-bar/react.dark.layout.json";
import reactLight from "../../units/chat-search-bar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const UNIT = "chat-search-bar";
const empty = `${UNIT}-empty`;
const matches = `${UNIT}-matches`;
const single = `${UNIT}-single`;
const id = (name: string) => `id:${name}`;
const position = (name: string, value: string) => `${id(`${name}-status`)} >> text:${value}`;

type Step = { press?: string; hover?: string; focus?: string; key?: string; type?: string; text?: string; waitFor?: string };
const scenarios: readonly { id: string; from: string; steps: readonly Step[] }[] = interactions;

async function openSearch(params?: Record<string, string>) {
  const app = await openUnit(UNIT, { clock: {} }, params);
  await app.waitFor(position(matches, "4 sur 4"));
  return app;
}

describe("ChatSearchBar", () => {
  for (const [scheme, dump] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every reference state with React's height, fill, opacity and text in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.waitFor(position(matches, "4 sur 4"));
      const reference: ReferenceDump & { nodes: { text?: string | null; testID: string }[] } = dump;
      for (const state of chatSearchBarStates) {
        const parts = [state.id, ...["query", "previous", "next", "close"].map((part) => `${state.id}-${part}`)];
        if (state.query) parts.push(`${state.id}-status`);
        for (const part of parts) {
          expect(reference.nodes.filter((node) => node.testID === part)).toHaveLength(1);
          expect(app.count(id(part))).toBe(1);
        }
        expect(app.value(id(`${state.id}-query`))).toBe(state.query);
      }
      expectReferenceBoxes(app, reference);
      for (const node of reference.nodes) {
        if (node.text) expect(app.shows(`${id(node.testID)} >> text:${node.text}`)).toBe(true);
      }
    });
  }

  test("announces search results and labels every control, including disabled navigation", async () => {
    const app = await openSearch();
    expect(app.accessibility(id(empty))?.role).toBe("search");
    for (const bar of [empty, matches]) {
      expect(app.accessibility(id(`${bar}-query`))).toMatchObject({ name: "Rechercher dans cette conversation" });
      expect(app.value(id(`${bar}-query`))).not.toBeNull();
      expect(app.accessibility(id(`${bar}-previous`))).toMatchObject({ role: "button", name: "Résultat précédent", disabled: bar === empty });
      expect(app.accessibility(id(`${bar}-next`))).toMatchObject({ role: "button", name: "Résultat suivant", disabled: bar === empty });
      expect(app.accessibility(id(`${bar}-close`))).toMatchObject({ role: "button", name: "Fermer la recherche", disabled: false });
    }

    for (const suffix of ["previous", "next"]) {
      await expect(app.press(id(`${empty}-${suffix}`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.shows(id(`${empty}-status`))).toBe(false);
    }
    expect(probeCount(app, `${empty}:onTakeViewport`)).toBe(0);
    expect(probeCount(app, `${empty}:onClose`)).toBe(0);
  });

  for (const interaction of scenarios) {
    test(interaction.id, async () => {
      const app = await openSearch();
      for (const step of interaction.steps) {
        if (step.press) await app.press(id(step.press));
        if (step.hover) await app.hover(id(step.hover));
        if (step.focus) await app.type(id(step.focus), "");
        if (step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.type) await app.type(id(step.type), step.text ?? "");
        if (step.waitFor) await app.waitFor(id(step.waitFor));
      }

      switch (interaction.id) {
        case "chat-search-bar-typed-short":
          expect(app.shows(position(empty, "3 caractères min."))).toBe(true);
          expect(app.value(id(`${empty}-query`))).toBe("ab");
          break;
        case "chat-search-bar-pressed-previous":
        case "chat-search-bar-shift-enter":
          expect(app.shows(position(matches, "3 sur 4"))).toBe(true);
          expect(probeCount(app, `${matches}:show:quokka-message:previous:2`)).toBe(1);
          expect(probeCount(app, `${matches}:onTakeViewport`)).toBe(2);
          break;
        case "chat-search-bar-pressed-next":
        case "chat-search-bar-enter":
          expect(app.shows(position(matches, "1 sur 4"))).toBe(true);
          expect(probeCount(app, `${matches}:show:quokka-message:index:0`)).toBe(1);
          expect(probeCount(app, `${matches}:onTakeViewport`)).toBe(2);
          break;
        case "chat-search-bar-pressed-close":
        case "chat-search-bar-escape":
        case "chat-search-bar-tab-past-disabled":
          expect(app.shows(id(empty))).toBe(false);
          expect(probeCount(app, `${empty}:onClose`)).toBe(1);
          break;
        case "chat-search-bar-tab-to-previous":
          expect(app.shows(position(matches, "4 sur 4"))).toBe(true);
          await app.keyboard.press("space");
          expect(app.shows(position(matches, "3 sur 4"))).toBe(true);
          expect(probeCount(app, `${matches}:show:quokka-message:previous:2`)).toBe(1);
          break;
        default: {
          const tooltip = interaction.steps.find((step) => step.waitFor)?.waitFor;
          expect(tooltip).toBeDefined();
          expect(app.shows(id(tooltip ?? ""))).toBe(true);
          expect(probeCount(app, `${interaction.from}:onClose`)).toBe(0);
        }
      }
    });
  }

  test("queued keyboard steps land in order and emphasize the match named by the counter", async () => {
    const app = await openSearch({ manualLanding: "true" });
    const settle = () => app.host.send(`${matches}:settle`);
    await settle();
    expect(probeCount(app, `${matches}:highlight:38`)).toBe(1);
    await app.type(id(`${matches}-query`), "");
    for (let press = 0; press < 3; press += 1) await app.keyboard.press("enter");
    expect(app.shows(position(matches, "1 sur 4"))).toBe(true);
    expect(probeCount(app, `${matches}:show:quokka-message:next:1`)).toBe(0);
    await settle();
    expect(app.shows(position(matches, "2 sur 4"))).toBe(true);
    await settle();
    expect(probeCount(app, `${matches}:show:quokka-message:next:2`)).toBe(1);
    await settle();
    expect(app.shows(position(matches, "3 sur 4"))).toBe(true);
    expect(probeCount(app, `${matches}:highlight:26`)).toBe(1);
    expect(probeCount(app, `${matches}:onTakeViewport`)).toBe(4);
  });

  test("interrupting a landing drops queued steps and the next press emphasizes the next requested match", async () => {
    const app = await openSearch({ manualLanding: "true" });
    const settle = () => app.host.send(`${matches}:settle`);
    await settle();
    await app.type(id(`${matches}-query`), "");
    await app.keyboard.press("shift+enter");
    await app.keyboard.press("shift+enter");
    await app.host.send(`${matches}:interrupt`);
    await settle();
    expect(app.shows(position(matches, "3 sur 4"))).toBe(true);
    expect(probeCount(app, `${matches}:highlight:26`)).toBe(0);
    expect(probeCount(app, `${matches}:onTakeViewport`)).toBe(1);
    await app.keyboard.press("shift+enter");
    await settle();
    expect(app.shows(position(matches, "2 sur 4"))).toBe(true);
    expect(probeCount(app, `${matches}:highlight:14`)).toBe(1);
  });

  test("a lone match is revealed again from its last locator and retains its position", async () => {
    const app = await openSearch();
    expect(app.shows(position(single, "1 sur 1"))).toBe(true);
    expect(probeCount(app, `${single}:highlight:12`)).toBe(1);
    await app.press(id(`${single}-next`));
    expect(probeCount(app, `${single}:show:unique-message:shown:0`)).toBe(1);
    expect(probeCount(app, `${single}:highlight:12`)).toBe(2);
    expect(app.shows(position(single, "1 sur 1"))).toBe(true);
  });

  test("the transcript receives the matching message and terms, and closing clears its highlights", async () => {
    const app = await openSearch();
    expect(probeCount(app, `${matches}:paint:quokka-message:quokka`)).toBe(1);
    const before = probeCount(app, `${matches}:clear-highlights`);
    await app.press(id(`${matches}-close`));
    expect(probeCount(app, `${matches}:clear-highlights`)).toBe(before + 1);
    expect(probeCount(app, `${matches}:onClose`)).toBe(1);
  });

  test("typing defers the query and clearing a pending search returns to idle", async () => {
    const app = await openSearch();
    await app.type(id(`${empty}-query`), "pending");
    expect(app.shows(id(`${empty}-status`))).toBe(false);
    await app.waitFor(position(empty, "Recherche…"));
    await app.clear(id(`${empty}-query`));
    await app.clock?.runFor(220);
    expect(app.shows(id(`${empty}-status`))).toBe(false);
    expect(app.accessibility(id(`${empty}-next`))?.disabled).toBe(true);
  });
});
