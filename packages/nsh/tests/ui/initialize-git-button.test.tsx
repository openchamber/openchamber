import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  INITIALIZE_GIT_ERROR_TOAST,
  INITIALIZE_GIT_FAILURE_DETAIL,
  initializeGitButtonStates,
} from "../../src/ui/initialize-git-button.states";
import interactions from "../../units/initialize-git-button/interactions.json";
import reactDark from "../../units/initialize-git-button/react.dark.layout.json";
import reactLight from "../../units/initialize-git-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "initialize-git-button";
const label = "Inicializar Git";

const probeName = (action: "init" | "recheck", id: string) => {
  const state = initializeGitButtonStates.find((state) => state.id === id);
  if (!state) throw new Error(`Unknown fixture state ${id}`);
  return `${action}:${id}:${state.props.directory}`;
};

async function openFixture(options?: Parameters<typeof openUnit>[1]) {
  const app = await openUnit(unit, options);
  await app.waitUntil(() => app.texts().includes(label));
  return app;
}

const errorTitles = new Map([
  [`${unit}-not-detected`, "O Git foi inicializado, mas o OpenChamber não vê um repositório aqui. Isso acontece quando o OpenCode roda em outra máquina ou em um contêiner."],
  [`${unit}-missing-route`, "Inicializar o Git requer o OpenCode 2.0.23 ou mais recente."],
  [`${unit}-failed`, "Não foi possível inicializar o Git"],
]);

describe("InitializeGitButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openFixture({ colorScheme: scheme });
      for (const { id } of initializeGitButtonStates) {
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
    const app = await openFixture();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("offers initialization in project folders and hides it at home, at roots, and with no directory", async () => {
    const app = await openFixture();
    for (const name of ["base", "narrow", "busy", "rtl", "success", "not-detected", "missing-route", "failed"]) {
      const node = app.accessibility(`id:${unit}-${name}`);
      expect(node?.role).toBe("button");
      expect(node?.name).toBe(label);
    }
    for (const name of ["home", "posix-root", "windows-root", "empty"]) {
      expect(app.count(`id:${unit}-${name}`)).toBe(0);
    }
  });

  test("the busy buttons are dimmed and cannot start another initialization", async () => {
    const app = await openFixture();
    for (const name of ["busy", "rtl"]) {
      const id = `${unit}-${name}`;
      const selector = `id:${id}`;
      expect(app.accessibility(selector)?.disabled).toBe(true);
      expect(app.viewStyle(selector)?.opacity).toBe(0.5);
      await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, probeName("init", id))).toBe(0);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openFixture();
      const selector = `id:${from}`;
      const fill = app.viewStyle(selector)?.backgroundColor;
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const initialized = id !== `${unit}-hovered` && id !== `${unit}-focused`;
      if (from === `${unit}-success`) await app.waitUntil(() => app.count(selector) === 0);
      expect(probeCount(app, probeName("init", from))).toBe(initialized ? 1 : 0);
      if (!initialized) {
        expect(app.viewStyle(selector)?.backgroundColor).not.toBe(fill);
        return;
      }

      const errorTitle = errorTitles.get(from);
      const rechecked = from === `${unit}-success` || from === `${unit}-not-detected`;
      expect(probeCount(app, probeName("recheck", from))).toBe(rechecked ? 1 : 0);
      if (from === `${unit}-success`) return;
      if (errorTitle) {
        expect(app.enabled(selector)).toBe(true);
        expect(app.texts()).toContain(errorTitle);
        expect(app.accessibility(`id:${INITIALIZE_GIT_ERROR_TOAST}-action`)).toMatchObject({ role: "button", name: "Copy" });
        expect(app.accessibility(`id:${INITIALIZE_GIT_ERROR_TOAST}-close`)).toMatchObject({ role: "button", name: "Fechar" });
        if (from === `${unit}-failed`) expect(app.texts()).toContain(INITIALIZE_GIT_FAILURE_DETAIL);
      } else {
        expect(app.enabled(selector)).toBe(false);
        await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(probeCount(app, probeName("init", from))).toBe(1);
      }
    });
  }
});
