import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sourceBoardVotesStates, VOTES_UNIT } from "../../src/ui/source-board-votes.states";
import interactions from "../../units/source-board-votes/interactions.json";
import reactDark from "../../units/source-board-votes/react.dark.layout.json";
import reactLight from "../../units/source-board-votes/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const base = `${VOTES_UNIT}-base`;
const disabled = `${VOTES_UNIT}-disabled`;
const negative = `${base}-row-0-vote--2`;
const zero = `${base}-row-0-vote-0`;
const positive = `${base}-row-0-vote-2`;
const rtlZero = `${VOTES_UNIT}-rtl-row-0-vote-0`;
const disabledPositive = `${disabled}-row-0-vote-2`;
const selector = (id: string) => `id:${id}`;
type VoteReferenceNode = ReferenceDump["nodes"][number] & { text?: string | null };

async function fixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(VOTES_UNIT, { platform: "linux", colorScheme, clock: {} });
  await app.waitFor(selector(base));
  return app;
}

const voteResult = (app: App, votes: Record<string, number>) =>
  probeCount(app, `${base}:votes:${JSON.stringify(votes)}`);
const nameWithoutIsolates = (name: string | undefined) => name?.replace(/[\u2066-\u2069]/g, "");

describe("SourceBoardVotes", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each state matches React's height, fill and text (${scheme})`, async () => {
      const app = await fixture(scheme);
      const ids = new Set(reference.nodes.map((node: VoteReferenceNode) => node.testID));
      for (const { id, props } of sourceBoardVotesStates) {
        expect(ids.has(`${id}-frame`)).toBe(true);
        const labels = props.labels.filter((label) => label.permitted.length > 0);
        expect(ids.has(id)).toBe(labels.length > 0);
        expect(app.count(selector(id))).toBe(labels.length > 0 ? 1 : 0);
        for (const [index, label] of labels.entries()) {
          const row = `${id}-row-${index}`;
          expect(ids.has(row)).toBe(true);
          expect(ids.has(`${row}-name`)).toBe(true);
          expect(ids.has(`${row}-history`)).toBe(label.votes.some(({ value }) => value !== 0));
          for (const value of label.permitted) expect(ids.has(`${row}-vote-${value}`)).toBe(true);
        }
      }
      expectReferenceBoxes(app, reference);
      const texts = app.texts();
      for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
      await app.hover(selector(positive));
      await app.waitFor(selector(`${positive}-tooltip`));
      expectReactBox({ id: positive, hover: app.viewStyle(selector(positive))?.backgroundColor ?? null }, {
        id: positive, hover: referenceState(reference, positive, "hover"),
      });
      await app.hover(selector(`${base}-row-1-vote-1`));
      expectReactBox({ id: `${base}-row-1-vote-1`, hover: app.viewStyle(selector(`${base}-row-1-vote-1`))?.backgroundColor ?? null }, {
        id: `${base}-row-1-vote-1`, hover: referenceState(reference, `${base}-row-1-vote-1`, "hover"),
      });
    });
  }

  test("names every group and button, sorts votes, and omits restricted rows and zero history", async () => {
    const app = await fixture();
    for (const { id, props } of sourceBoardVotesStates) {
      const labels = props.labels.filter((label) => label.permitted.length > 0);
      if (!labels.length) {
        expect(app.shows(selector(id))).toBe(false);
        continue;
      }
      expect(app.accessibility(selector(id))).toMatchObject({ role: "group", name: "الأصوات" });
      for (const [index, label] of labels.entries()) {
        const row = `${id}-row-${index}`;
        for (const value of label.permitted) {
          const control = selector(`${row}-vote-${value}`);
          const button = app.accessibility(control);
          expect(button?.role).toBe("button");
          expect(nameWithoutIsolates(button?.name)).toBe(`التصويت بـ ${value > 0 ? "+" : ""}${value} على ${label.name}`);
          expect(button?.pressed).toBe(String(props.votes[label.name] === value));
          expect(app.enabled(control)).toBe(!props.disabled);
        }
      }
    }
    expect(app.layout(selector(negative))!.x).toBeLessThan(app.layout(selector(zero))!.x);
    expect(app.layout(selector(zero))!.x).toBeLessThan(app.layout(selector(positive))!.x);
    expect(app.layout(selector(`${VOTES_UNIT}-rtl-row-0-vote--2`))!.x).toBeGreaterThan(app.layout(selector(rtlZero))!.x);
    expect(app.layout(selector(`${VOTES_UNIT}-narrow-row-0-vote-2`))!.y)
      .toBeGreaterThan(app.layout(selector(`${VOTES_UNIT}-narrow-row-0-vote--3`))!.y);
    expect(app.texts()).toContain("alex +1, sam -1");
    expect(app.texts().some((text) => text.includes("casey") || text === "Restricted")).toBe(false);
  });

  test("disabled votes stay selected without taking presses", async () => {
    const app = await fixture();
    const chip = selector(disabledPositive);
    expect(app.accessibility(chip)).toMatchObject({ disabled: true, pressed: "true" });
    await expect(app.press(chip)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${disabled}:onChange`)).toBe(0);
    expect(app.accessibility(chip)?.pressed).toBe("true");
  });

  test("a held touch shows the vote description until 1.6 seconds after release", async () => {
    const app = await fixture();
    if (!headless(app)) return;
    const tip = selector(`${positive}-tooltip`);
    await app.touch([{ id: 1, actions: [{ type: "down", target: selector(positive) }, { type: "pause", duration: 300 }] }]);
    expect(app.shows(tip)).toBe(false);
    await app.waitFor(tip);
    await app.touch([{ id: 1, actions: [{ type: "up" }, { type: "pause", duration: 800 }] }]);
    expect(app.shows(tip)).toBe(true);
    await app.waitUntil(() => !app.shows(tip));
    expect(probeCount(app, `${base}:onChange`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await fixture();
      let presses = 0;
      for (const step of interaction.steps) {
        if ("press" in step) {
          await app.press(selector(step.press));
          expect(probeCount(app, `${base}:onChange`)).toBe(++presses);
          expect(app.accessibility(selector(step.press))?.pressed)
            .toBe(presses === 3 || interaction.id === "clear-second-label" ? "false" : "true");
        } else if ("hover" in step && step.hover !== undefined) {
          await app.hover(selector(step.hover));
        } else if ("waitFor" in step && step.waitFor !== undefined) {
          await app.waitFor(selector(step.waitFor));
        } else if ("key" in step && step.key !== undefined) {
          await app.keyboard.press(step.key.toLowerCase());
          if (step.key === "Escape") await app.waitUntil(() => !app.shows(selector(`${negative}-tooltip`)));
          if (step.key === "Enter") {
            expect(voteResult(app, { Verified: 1, "Code-Review": -2 })).toBe(1);
            expect(app.accessibility(selector(negative))?.pressed).toBe("true");
          }
        }
      }

      switch (interaction.id) {
        case "pick-replace-and-clear":
          expect(voteResult(app, { Verified: 1, "Code-Review": -2 })).toBe(1);
          expect(voteResult(app, { Verified: 1, "Code-Review": 2 })).toBe(1);
          expect(voteResult(app, { Verified: 1 })).toBe(1);
          expect(app.accessibility(selector(negative))?.pressed).toBe("false");
          expect(app.accessibility(selector(`${base}-row-1-vote-1`))?.pressed).toBe("true");
          break;
        case "clear-second-label":
          expect(voteResult(app, {})).toBe(1);
          break;
        case "described-hover":
          expect(app.texts()).toContain("Ready to submit");
          expect(app.layout(selector(positive))!.y - app.layout(selector(`${positive}-tooltip`))!.y
            - app.layout(selector(`${positive}-tooltip`))!.height).toBe(6);
          break;
        case "translated-fallback-hover":
          expect(app.texts().map(nameWithoutIsolates)).toContain(nameWithoutIsolates(app.accessibility(selector(rtlZero))?.name));
          break;
        case "disabled-hover":
          expect(app.texts()).toContain("Ready to submit");
          expect(probeCount(app, `${disabled}:onChange`)).toBe(0);
          break;
        case "keyboard-focus":
        case "tab-skips-disabled":
          expect(probeCount(app, `${base}:onChange`)).toBe(0);
          break;
        case "hover-replaces-focused-hint":
          await app.waitUntil(() => !app.shows(selector(`${negative}-tooltip`)));
          expect(probeCount(app, `${base}:onChange`)).toBe(0);
          break;
        case "keyboard-dismiss-enter-and-space":
          expect(probeCount(app, `${base}:onChange`)).toBe(2);
          expect(voteResult(app, { Verified: 1, "Code-Review": 0 })).toBe(1);
          expect(app.accessibility(selector(zero))?.pressed).toBe("true");
          expect(app.accessibility(selector(negative))?.pressed).toBe("false");
          break;
      }
    });
  }
});
