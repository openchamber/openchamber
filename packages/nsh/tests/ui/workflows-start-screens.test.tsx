import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  WORKFLOWS_START_ERROR,
  WORKFLOWS_START_SCREENS,
  workflowsManagedState,
  workflowsStartScreensStates,
} from "../../src/ui/workflows-start-screens.states";
import interactions from "../../units/workflows-start-screens/interactions.json";
import reactDark from "../../units/workflows-start-screens/react.dark.layout.json";
import reactLight from "../../units/workflows-start-screens/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = WORKFLOWS_START_SCREENS;
const empty = `${unit}-empty`;
const enable = `${unit}-enable`;
const pending = `${unit}-pending`;
const failure = `${unit}-failure`;
const reference = { light: reactLight, dark: reactDark };

type LayoutNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states?: { hover?: { background: string | null } };
};

async function openStartScreens(scheme: "light" | "dark" = "light", params?: Record<string, string>) {
  const app = await openUnit(unit, { colorScheme: scheme }, params);
  await app.waitFor(`id:${empty}-new`);
  return app;
}

async function play(app: App, suffix: string) {
  const scenario = interactions.find(({ id }) => id === `${unit}-${suffix}`);
  if (!scenario) throw new Error(`Missing interaction: ${suffix}`);
  await app.waitFor(`id:${scenario.from}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

const presets = {
  new: null,
  review: {
    task: "Зроби ревʼю кожного відкритого пул-реквесту в цьому репозиторії. Один агент на пул-реквест читає його diff і перелічує баги та відсутні тести. Поверни таблицю з номером, назвою, висновком і коротким підсумком для кожного.",
    start: "manual",
    when: "",
  },
  triage: {
    task: "Переглянь issues, відкриті з учорашнього дня: познач дублікати, попроси кроки для відтворення там, де їх немає, і дай мені короткий список тих, за які варто взятися.",
    start: "schedule",
    when: "У будні о 9:00",
  },
  pr: {
    task: "Коли на GitHub відкривають пул-реквест, прочитай його diff і напиши перше ревʼю: ризики, відсутні тести й питання до автора. Агенти лише читають файли.",
    start: "event",
    when: "Відкрито пул-реквест на GitHub",
  },
};

function expectPreset(app: App, choice: keyof typeof presets) {
  expect(app.storage()[`${empty}:preset`]).toBe(JSON.stringify(presets[choice]));
  expect(probeCount(app, `${empty}:onNew`)).toBe(1);
}

describe("Workflow start screens", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React height and fill (${scheme})`, async () => {
      const app = await openStartScreens(scheme);
      for (const { id } of workflowsStartScreensStates) {
        const frame = `${id}-frame`;
        if (!reference[scheme].nodes.some((node: LayoutNode) => node.testID === frame)) throw new Error(`Missing React layout for ${frame}`);
        expect(app.count(`id:${frame}`)).toBe(1);
        const expected = reference[scheme].nodes.find((node: LayoutNode) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      await play(app, "review-hover");
      const row = reference[scheme].nodes.find((node: LayoutNode) => node.testID === `${empty}-review`);
      const hoverFill = row?.states?.hover?.background;
      if (!hoverFill) throw new Error("Missing React review hover fill");
      expectReactBox({ id: `${empty}-review`, hover: app.viewStyle(`id:${empty}-review`)?.backgroundColor ?? null }, {
        id: `${empty}-review`, hover: hoverFill,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openStartScreens();
    for (const node of reactLight.nodes) if (node.text) expect(app.texts()).toContain(node.text);
  });

  test("all actions and examples have the same button names in narrow and RTL frames", async () => {
    const app = await openStartScreens();
    for (const state of workflowsStartScreensStates) {
      const labels = state.kind === "empty" ? {
        new: "Новий воркфлоу",
        review: "Ревʼю кожного відкритого пул-реквесту Один агент на пул-реквест, таблиця висновків",
        triage: "Сортувати нові issues щоранку Запускається сам у будні о 9:00",
        pr: "Перше ревʼю нового пул-реквесту на GitHub Запускається за подією GitHub; його агенти лише читають",
      } : { enable: "Увімкнути воркфлоу" };
      for (const [suffix, name] of Object.entries(labels)) {
        expect(app.accessibility(`id:${state.id}-${suffix}`)).toMatchObject({ role: "button", name });
      }
    }
  });

  for (const choice of ["new", "review", "triage", "pr"] as const) {
    test(`${choice} opens the form once with the localized preset`, async () => {
      const app = await openStartScreens();
      await play(app, `${choice}-press`);
      expectPreset(app, choice);
    });
  }

  test("Tab focuses without activating, then Enter opens a blank workflow", async () => {
    const app = await openStartScreens();
    await play(app, "new-focus");
    expect(probeCount(app, `${empty}:onNew`)).toBe(0);
    await app.keyboard.press("enter");
    expectPreset(app, "new");
  });

  for (const [scenario, choice] of [["new-enter", "new"], ["review-space", "review"]] as const) {
    test(`${scenario} fires once`, async () => {
      const app = await openStartScreens();
      await play(app, scenario);
      expectPreset(app, choice);
    });
  }

  for (const scenario of ["enable-press", "enable-keyboard"]) {
    test(`${scenario} saves once and opens the empty screen after persistence succeeds`, async () => {
      const app = await openStartScreens();
      await play(app, scenario);
      expect(probeCount(app, `${enable}:save`)).toBe(1);
      expect(app.storage()[`${enable}:changes`]).toBe('{"agentWorkflowToolEnabled":true}');
      expect(probeCount(app, `${enable}:setEnabled`)).toBe(1);
      expect(app.count(`id:${enable}-enable`)).toBe(0);
      expect(app.count(`id:${enable}-saved-new`)).toBe(1);
    });
  }

  test("a pending save disables the action and ignores another press", async () => {
    const app = await openStartScreens();
    await play(app, "saving");
    const button = `id:${pending}-enable`;
    expect(app.enabled(button)).toBe(false);
    expect(app.accessibility(button)?.disabled).toBe(true);
    await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${pending}:save`)).toBe(1);
    expect(probeCount(app, `${pending}:setEnabled`)).toBe(0);
  });

  test("a failed save leaves workflows off and allows retry", async () => {
    const app = await openStartScreens();
    await play(app, "save-failed");
    expect(app.texts()).toContain("Не вдалося увімкнути воркфлоу");
    expect(probeCount(app, `${failure}:save`)).toBe(1);
    expect(probeCount(app, `${failure}:setEnabled`)).toBe(0);
    expect(app.enabled(`id:${failure}-enable`)).toBe(true);
    await app.press(`id:${failure}-enable`);
    expect(probeCount(app, `${failure}:save`)).toBe(2);
  });

  test("administrator policy replaces the action with the managed explanation", async () => {
    const app = await openUnit(`${unit}-managed`);
    await app.waitFor(`id:${workflowsManagedState.id}-body`);
    expect(app.texts()).toContain("Ваш адміністратор вимкнув воркфлоу на цьому компʼютері.");
    expect(app.count(`id:${workflowsManagedState.id}-enable`)).toBe(0);
    expect(probeCount(app, `${workflowsManagedState.id}:save`)).toBe(0);
  });
});
