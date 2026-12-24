import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { skillUseFieldOptions, skillUseFieldStates } from "../../src/ui/skill-use-field.states";
import interactions from "../../units/skill-use-field/interactions.json";
import reactDark from "../../units/skill-use-field/react.dark.layout.json";
import reactLight from "../../units/skill-use-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const labels = { auto: "Automatically", manual: "When called", off: "Off" };
const tips = {
  info: "Off adds a rule to the OpenCode config and leaves the skill's files as they are.",
  auto: "Agents load it on their own when a task calls for it.",
  manual: "The agent won't pick this skill on its own. It loads only when you call it by name.",
  off: "Off: agents can't use this skill. Its files stay as they are.",
};
const unit = "skill-use-field";
const a11y = (app: App, id: string) => {
  const group = id.replace(/-(auto|manual|off)$/, "-choices");
  return app.accessibility(group === id ? `id:${id}` : `id:${group} >> id:${id}`);
};

function openEnglish(state?: string) {
  return openUnit(unit, { clock: {} }, { locale: "en", state: state ?? "" });
}

function expectSelection(app: App, id: string, value: keyof typeof labels) {
  for (const option of skillUseFieldOptions) {
    const node = a11y(app, `${id}-${option}`);
    if (node) expect(node.pressed).toBe(String(option === value));
  }
  expect(a11y(app, `${id}-${value}`)?.pressed).toBe("true");
}

function expectWrites(app: App, from: string, written: { manual?: boolean; enabled?: boolean } = {}) {
  const directory = skillUseFieldStates.find(({ id }) => id === from)?.props.directory;
  for (const value of [true, false]) {
    expect(probeCount(app, `${from}:manual:${value}`)).toBe(Number(written.manual === value));
    expect(probeCount(app, `${from}:switch:review:${value}:${directory}`)).toBe(Number(written.enabled === value));
  }
}

async function play(app: App, steps: typeof interactions[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press.replace(/-hint-trigger$/, "-trigger")}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if (step.waitFor) {
      const part = skillUseFieldOptions.find((option) => step.waitFor?.endsWith(`-${option}-tooltip`));
      if (part) await app.waitFor(`text:${tips[part]}`);
      else await app.waitFor(`id:${step.waitFor.replace(/-info-tooltip$/, "-info-popup")}`);
    }
  }
}

describe("SkillUseField", () => {
  for (const [scheme, dump] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill and opacity (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      const reference: ReferenceDump = dump;
      const ids = reference.nodes.map((node) => node.testID);
      for (const { id, props } of skillUseFieldStates) {
        expect(ids).toContain(id);
        expect(ids).toContain(`${id}-choices`);
        expect(ids).toContain(`${id}-info`);
        for (const option of skillUseFieldOptions) {
          if (option !== "off" || props.skill) expect(ids).toContain(`${id}-${option}`);
        }
      }
      expectReferenceBoxes(app, reference);
    });
  }

  test("shows the translated labels and complete rule descriptions from React", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    const texts = app.texts();
    const reference: { nodes: { text: string | null }[] } = reactLight;
    const expected = reference.nodes.flatMap(({ text }) => text ? [text] : []);
    expect(expected.length).toBeGreaterThan(skillUseFieldStates.length);
    for (const text of expected) {
      expect(texts.some((part, index) => part === text || part + (texts[index + 1] ?? "") === text)).toBe(true);
    }
  });

  test("names the info button, pressed buttons and their group, with the right disabled controls", async () => {
    const app = await openEnglish();
    for (const { id, props, switchState } of skillUseFieldStates) {
      expect(a11y(app, `${id}-choices`)).toMatchObject({ role: "group", name: "Agents use it" });
      expect(a11y(app, `${id}-info`)).toMatchObject({ role: "button", name: "More information", expanded: false });
      const locked = Boolean(props.skill && !switchState?.switchable);
      const value = switchState?.enabled === false ? "off" : props.manual ? "manual" : "auto";
      expectSelection(app, id, value);
      for (const option of skillUseFieldOptions) {
        const selector = `${id}-${option}`;
        if (option === "off" && !props.skill) {
          expect(app.count(`id:${selector}`)).toBe(0);
          continue;
        }
        const disabled = locked || (props.manualLocked && option !== "off" && (option === "manual") !== props.manual);
        expect(a11y(app, selector)).toMatchObject({ role: "button", name: labels[option], disabled });
      }
    }
  });

  test("unknown rules and manual locks block the write and leave the selected value intact", async () => {
    for (const [name, disabled, selected] of [
      ["auto-locked", "manual", "auto"],
      ["manual-locked", "auto", "manual"],
      ["blocked", "auto", "off"],
      ["unknown", "off", "auto"],
    ] as const) {
      const from = `${unit}-${name}`;
      const app = await openEnglish(from);
      await expect(app.press(`id:${from}-${disabled}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expectSelection(app, from, selected);
      expectWrites(app, from);
    }
  });

  test("touch can show chip and info hints without changing selection", async () => {
    const from = `${unit}-auto`;
    const app = await openUnit(unit, { platform: "ios", clock: {} }, { locale: "en", state: from });
    await app.dragAndHold(`id:${from}-manual`, { x: 0 }, { hold: 650 });
    await app.waitFor(`text:${tips.manual}`);
    await app.drop();
    expect(app.texts()).toContain(tips.manual);
    expectSelection(app, from, "auto");
    expectWrites(app, from);
    await app.waitUntil(() => !app.shows(`text:${tips.manual}`));
    await app.press(`id:${from}-info`);
    await app.waitFor(`id:${from}-info-popup`);
    expect(a11y(app, `${from}-info`)?.expanded).toBe(true);
    await app.press(`id:${from}-info`);
    await app.waitUntil(() => !app.shows(`id:${from}-info-popup`));
    expect(a11y(app, `${from}-info`)?.expanded).toBe(false);
    expectWrites(app, from);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const { id, from, steps } = interaction;
      const app = await openEnglish(from);
      await play(app, steps);
      switch (id) {
        case "skill-use-field-draft-select-manual":
          expectSelection(app, from, "manual");
          expectWrites(app, from, { manual: true });
          break;
        case "skill-use-field-select-auto-with-space":
          expectSelection(app, from, "auto");
          expectWrites(app, from, { manual: false });
          break;
        case "skill-use-field-switch-off":
          expectSelection(app, from, "off");
          expectWrites(app, from, { enabled: false });
          break;
        case "skill-use-field-enable-manual-with-enter":
          expectSelection(app, from, "manual");
          expectWrites(app, from, { enabled: true, manual: true });
          break;
        case "skill-use-field-enable-same-mode":
          expectSelection(app, from, "manual");
          expectWrites(app, from, { enabled: true });
          break;
        case "skill-use-field-enable-auto-from-manual":
          expectSelection(app, from, "auto");
          expectWrites(app, from, { enabled: true, manual: false });
          break;
        case "skill-use-field-saving":
          expectSelection(app, from, "auto");
          for (const option of skillUseFieldOptions) expect(a11y(app, `${from}-${option}`)?.disabled).toBe(true);
          await expect(app.press(`id:${from}-off`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expectWrites(app, from, { enabled: false });
          break;
        case "skill-use-field-error":
          expectSelection(app, from, "off");
          expect(app.enabled(`id:${from}-manual`)).toBe(true);
          expect(app.texts()).toContain("Couldn't save the change to the OpenCode config.");
          expectWrites(app, from, { enabled: true });
          break;
        case "skill-use-field-locked-hint-outside-press":
          await app.waitUntil(() => !app.shows(`text:${tips.manual}`));
          expectSelection(app, from, "auto");
          expectWrites(app, from);
          break;
        case "skill-use-field-info-toggle-closed":
        case "skill-use-field-info-escape":
        case "skill-use-field-info-outside-press":
          await app.waitUntil(() => !app.shows(`id:${from}-info-popup`));
          expect(a11y(app, `${from}-info`)?.expanded).toBe(false);
          expectWrites(app, from);
          break;
        default: {
          const part = skillUseFieldOptions.find((option) => steps.at(-1)?.waitFor === `${from}-${option}-tooltip`) ?? "info";
          expect(app.texts()).toContain(tips[part]);
          if (part === "info") expect(a11y(app, `${from}-info`)?.expanded).toBe(true);
          expectWrites(app, from);
        }
      }
    });
  }
});
