import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import english from "../../src/lib/i18n/catalogs/en.json";
import { CATALOG_URLS } from "../../src/lib/i18n/catalog.generated";
import { gitOperationStatusStates } from "../../src/ui/git-operation-status.states";
import interactions from "../../units/git-operation-status/interactions.json";
import reactDark from "../../units/git-operation-status/react.dark.layout.json";
import reactLight from "../../units/git-operation-status/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const state = (name: string) => `git-operation-status-${name}`;
const selector = (name: string, part?: string) => `id:${state(name)}${part ? `-${part}` : ""}`;
const keys = new Map([["Tab", "tab"], ["Enter", "return"], ["Space", "space"]]);

describe("GitOperationStatus", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("git-operation-status", { colorScheme: scheme });
      for (const { id } of gitOperationStatusStates) {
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
    const app = await openUnit("git-operation-status");
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.text) expect(texts.join("\n")).toContain(node.text);
    }
  });

  test("a restored reference shows uncertainty and never offers to cancel a transfer it hasn't read", async () => {
    const app = await openUnit("git-operation-status");
    const panel = selector("restored");
    expect(app.shows(`${panel} >> text:git_saved`)).toBe(true);
    expect(app.accessibility(selector("restored", "restored-0-reference"))?.name).toBe("git_saved");
    expect(app.shows(selector("restored", "restored-1-status"))).toBe(true);
    expect(app.count(`${panel} >> text:Status unknown`)).toBe(2);
    expect(app.count(`${panel} >> text:Checking the previous Git transfer…`)).toBe(1);
    expect(app.shows(`${panel} >> text:Running`)).toBe(false);
    expect(app.shows(`${panel} >> text:Starting`)).toBe(false);
    expect(app.shows(selector("restored", "cancel"))).toBe(false);
    expect(app.accessibility(panel)).toMatchObject({ role: "region", name: "Git operation", busy: true });
  });

  test("shows the partial result and each step without exposing internals or replay controls", async () => {
    const app = await openUnit("git-operation-status");
    const panel = selector("partial");
    for (const text of ["Partly done", "Push rejected", "Fetch", "Pull", "Push"]) {
      expect(app.shows(`${panel} >> text:${text}`)).toBe(true);
    }
    for (const text of ["git_original", "TRANSPORT_FAILED", "Cancel", "Retry", "Check again"]) {
      expect(app.shows(`${panel} >> text:${text}`)).toBe(false);
    }
    expect(app.accessibility(panel)).toMatchObject({ role: "region", name: "Git operation", busy: false });
  });

  test("renders nothing for a local transfer, an empty reconciliation, or a successful transfer", async () => {
    const app = await openUnit("git-operation-status");
    for (const name of ["executing", "reconciling-empty", "succeeded", "missing", "empty"]) {
      expect(app.count(selector(name))).toBe(0);
    }
  });

  test("a running transfer rediscovered after reload can be checked without showing uncertainty", async () => {
    const app = await openUnit("git-operation-status");
    expect(app.count(`${selector("running")} >> text:Running`)).toBe(2);
    expect(app.shows(`${selector("running")} >> text:Status unknown`)).toBe(false);
    expect(app.shows(selector("running", "restored-0"))).toBe(false);
    expect(app.shows(selector("running", "cancel"))).toBe(false);
    expect(app.accessibility(selector("running", "refresh"))).toMatchObject({ role: "button", name: "Check again" });
  });

  test("unavailable active operations offer Check again and Cancel while the result is uncertain", async () => {
    const app = await openUnit("git-operation-status");
    expect(app.shows(`${selector("base")} >> text:Status unknown`)).toBe(true);
    expect(app.shows(`${selector("base")} >> text:Partly done`)).toBe(false);
    expect(app.texts().join("\n")).toContain("not known whether this went through");
    expect(app.accessibility(selector("base", "refresh"))).toMatchObject({ role: "button", name: "Check again", disabled: false });
    expect(app.accessibility(selector("base", "cancel"))).toMatchObject({ role: "button", name: "Cancel", disabled: false });
    expect(app.shows(selector("unknown", "cancel"))).toBe(false);
    expect(app.shows(selector("unknown", "settled-1-reference"))).toBe(true);
  });

  test("shows only hydration problems and the redacted endpoint", async () => {
    const app = await openUnit("git-operation-status");
    expect(app.texts().join("\n")).toContain("vendor/module · Submodule · Authorization required · https://modules.example/module.git");
    expect(app.texts().join("\n")).toContain("assets/logo.psd");
    expect(app.shows(selector("hydration", "settled-0-hydration-2"))).toBe(false);
  });

  test("long reports scroll inside the narrow card while the actions stay in place", async () => {
    const app = await openUnit("git-operation-status");
    const scroll = selector("narrow", "scroll");
    const refresh = selector("narrow", "refresh");
    const inspect = selector("narrow", "inspect");
    const refreshY = app.layout(refresh)?.y;
    expect(app.layout(scroll)?.height).toBe(192);
    expect(app.layout(inspect)?.clipped).toBe(true);
    await app.scroll(scroll, 1000);
    await app.waitUntil(() => app.layout(inspect)?.clipped === false);
    expect(app.layout(refresh)?.y).toBe(refreshY);
  });

  test("Arabic feedback uses the translated region and button labels", async () => {
    const app = await openUnit("git-operation-status", {}, { locale: "ar" });
    await app.waitUntil(() => app.accessibility(selector("rtl"))?.name === "عملية Git");
    expect(app.accessibility(selector("rtl", "refresh"))?.name).toBe("التحقق مجددًا");
  });

  test("the operation feedback keys are translated in each of the original reference dictionaries", async () => {
    const operationKeys = Object.keys(english).filter((key) => key.startsWith("gitView.operation."));
    for (const language of ["de", "es", "fr", "ja", "ko", "pl", "pt-BR", "uk", "zh-CN", "zh-TW"] as const) {
      const response = await fetch(CATALOG_URLS[language]);
      expect(response.ok).toBe(true);
      const dictionary: Record<string, string> = await response.json();
      for (const key of operationKeys) expect(dictionary[key]).toBeTruthy();
      expect(dictionary["gitView.operation.unknownHint"]).not.toBe(english["gitView.operation.unknownHint"]);
    }
  });

  test("checking disables both buttons and blocks duplicate calls", async () => {
    const app = await openUnit("git-operation-status");
    for (const [part, action, name] of [["refresh", "onRefresh", "Check again"], ["cancel", "onCancel", "Cancel"]]) {
      const control = selector("checking", part);
      expect(app.accessibility(control)).toMatchObject({ role: "button", name, disabled: true });
      await expect(app.press(control)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${state("checking")}:${action}`)).toBe(0);
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("git-operation-status", { clock: {} });
      expect(app.shows(`id:${interaction.from}-refresh-tooltip`)).toBe(false);
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("key" in step) await app.keyboard.press(keys.get(step.key) ?? step.key);
      }

      const tooltip = interaction.id.endsWith("tooltip-open");
      const cancelling = interaction.id.includes("-cancel-");
      expect(probeCount(app, `${interaction.from}:onRefresh`)).toBe(tooltip || cancelling ? 0 : 1);
      expect(probeCount(app, `${interaction.from}:onCancel`)).toBe(cancelling ? 1 : 0);
      if (tooltip) {
        expect(app.texts()).toContain("See if the operation has finished");
      } else {
        expect(app.accessibility(`id:${interaction.from}`)?.busy).toBe(true);
        expect(app.enabled(`id:${interaction.from}-refresh`)).toBe(false);
        expect(app.enabled(`id:${interaction.from}-cancel`)).toBe(false);
      }
    });
  }
});
