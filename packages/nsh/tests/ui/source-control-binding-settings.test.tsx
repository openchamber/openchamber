import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { OpenOptions } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import english from "../../src/lib/i18n/catalogs/en.json";
import { showLocale, t } from "../../src/lib/i18n";
import { CATALOG_URLS } from "../../src/lib/i18n/catalog.generated";
import { repositoryConfigurationState, sourceControlBindingSettingsStates } from "../../src/ui/source-control-binding-settings.states";
import interactions from "../../units/source-control-binding-settings/interactions.json";
import reactDark from "../../units/source-control-binding-settings/react.dark.layout.json";
import reactLight from "../../units/source-control-binding-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "source-control-binding-settings";
const wide = sourceControlBindingSettingsStates[0].id;
type LayoutNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
  states?: { hover?: { background: string | null } };
};

function openState(id: string, colorScheme: OpenOptions["colorScheme"] = "light") {
  const { width, height } = repositoryConfigurationState(id);
  return openUnit(unit, { width, height, colorScheme }, { state: id });
}

describe("RepositoryConfigurationDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`open dialog and controls match React's heights and fills (${scheme})`, async () => {
      const app = await openState(wide, scheme);
      await app.waitFor(`id:${wide}`);
      const nodes: LayoutNode[] = react.nodes;
      for (const id of [wide, ...["backdrop", "header", "title", "description", "footer", "close", "settings", "close-icon", "trigger"].map((part) => `${wide}-${part}`)]) {
        const node = nodes.find((part) => part.testID === id);
        expect(node).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: node?.bounds.height, fill: node?.background,
        });
      }
    });
  }

  test("shows the reference texts, including the hydration editor", async () => {
    const app = await openState(wide);
    await app.waitFor(`id:${wide}`);
    const nodes: LayoutNode[] = reactLight.nodes;
    expect(nodes.find((node) => node.testID === `${wide}-description`)?.text).toBe(t("gitView.context.description"));
    expect(app.texts()).toContain(t("gitView.hydration.title"));
    expect(app.texts()).not.toContain(t("gitView.remotes.title"));
    for (const node of nodes) if (node.text && node.testID !== `${wide}-close-icon`) expect(app.texts()).toContain(node.text);
  });

  for (const { id, locale, props } of sourceControlBindingSettingsStates) {
    test(`exposes the visible controls with localized names in ${id}`, async () => {
      const app = await openState(id);
      await app.waitFor(`id:${props.open ? id : `${id}-trigger`}`);
      expect(app.count(`id:${id}`)).toBe(Number(props.open));
      expect(await showLocale(locale)).toBe(true);
      if (!props.open) {
        const trigger = app.accessibility(`id:${id}-trigger`);
        expect([trigger?.role, trigger?.name, trigger?.disabled]).toEqual(["button", t("gitView.context.configure"), false]);
        return;
      }

      const dialog = app.accessibility("role:dialog");
      expect(dialog?.name).toBe(t("gitView.context.configure"));
      expect(dialog?.description).toBe(t("gitView.context.description"));
      expect(app.accessibility(`id:${id}-title`)?.role).toBe("header");
      for (const [part, label] of [
        ["settings", t("gitView.context.settings")],
        ["close", t("dialog.common.actions.close")],
        ["close-icon", t("dialog.common.actions.close")],
      ]) {
        const node = app.accessibility(`id:${id}-${part}`);
        expect([node?.role, node?.name, node?.disabled]).toEqual(["button", label, false]);
      }
      const hydration = app.accessibility(`role:button[${t("gitView.hydration.title")}]`);
      expect([hydration?.role, hydration?.name, hydration?.expanded, hydration?.disabled]).toEqual([
        "button", t("gitView.hydration.title"), false, false,
      ]);
    });
  }

  test("stacks the narrow desktop footer, mirrors the RTL controls and docks the phone sheet", async () => {
    for (const variant of ["narrow", "rtl", "sheet"] as const) {
      const id = `${unit}-${variant}`;
      const state = repositoryConfigurationState(id);
      const app = await openState(id);
      await app.waitFor(`id:${id}`);
      const popup = app.layout(`id:${id}`);
      const settings = app.layout(`id:${id}-settings`);
      const close = app.layout(`id:${id}-close`);
      const icon = app.layout(`id:${id}-close-icon`);
      if (!popup || !settings || !close || !icon) throw new Error(`Missing dialog controls in ${id}`);
      if (variant === "narrow") {
        expect(popup.width).toBe(state.width - 32);
        expect(close.y).toBeLessThan(settings.y);
      } else {
        expect(close.y).toBe(settings.y);
      }
      if (variant === "rtl") {
        expect(icon.x - popup.x).toBe(10);
        expect(close.x).toBeLessThan(settings.x);
      }
      if (variant === "sheet") {
        expect(popup.width).toBe(state.width);
        expect(popup.y + popup.height).toBe(state.height);
      }
    }
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openState(scenario.from);
      await app.waitFor(`id:${scenario.from}-trigger`);
      const effect = scenario.id.slice(unit.length + 1);
      const settings = effect === "press-settings" || effect === "keyboard-settings";
      const staysOpen = effect.startsWith("hover-") || effect.startsWith("focus-");
      const opens = effect === "restore-focus" ? 2 : Number(effect === "trigger");
      const closes = Number(effect !== "trigger" && !staysOpen);
      const part = effect.split("-").slice(1).join("-");
      const selector = `id:${scenario.from}-${part}`;
      const restFill = app.viewStyle(selector)?.backgroundColor ?? null;

      for (const step of scenario.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      expect(probeCount(app, `${scenario.from}:open:true`)).toBe(opens);
      expect(probeCount(app, `${scenario.from}:open:false`)).toBe(closes);
      const expectedCalls = [
        ...(opens ? [`${scenario.from}:open:true`] : []),
        ...(closes ? [`${scenario.from}:open:false`] : []),
        ...(opens === 2 ? [`${scenario.from}:open:true`] : []),
        ...(settings ? [`${scenario.from}:page:git`, `${scenario.from}:settings:true:repository:false`] : []),
      ];
      expect((app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(`${scenario.from}:`))).toEqual(expectedCalls);
      expect(app.count(`id:${scenario.from}`)).toBe(Number(opens > 0 || staysOpen));
      if (staysOpen && part !== "close-icon") {
        const nodes: LayoutNode[] = reactLight.nodes;
        const hover = nodes.find((node) => node.testID === `${scenario.from}-${part}`)?.states?.hover?.background;
        expect(hover).toBeDefined();
        expectReactBox({ id: selector, hover: app.viewStyle(selector)?.backgroundColor ?? null }, { id: selector, hover });
        expect(hover).not.toBe(restFill);
      }
    });
  }

  test("retry stays disabled without a bound remote", async () => {
    const app = await openState(wide);
    await app.waitFor(`id:${wide}`);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    const retry = `role:button[${t("gitView.hydration.retry")}]`;
    await app.waitFor(retry);
    expect(app.accessibility(retry)?.disabled).toBe(true);
    await expect(app.press(retry)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${wide}:open:false`)).toBe(0);
  });

  test("ships the context, hydration repair, other remotes and stale identity copy", async () => {
    const locales = ["en", "de", "es", "fr", "ja", "ko", "pl", "pt-BR", "uk", "zh-CN", "zh-TW", "tr"] as const;
    const context = ["configure", "description", "needsAttention", "settings"] as const;
    const hydration = [
      "title", "description", "parentRemote", "retry", "endpoint", "chooseEndpoint", "identity",
      "authorizationNeeded", "lfsMissing", "kind.submodule", "kind.lfs", "status.succeeded",
      "status.failed", "status.cancelled", "status.authorization-required", "status.invalid",
      "status.client-missing", "status.not-needed",
    ] as const;
    const untranslated = new Set(["parentRemote", "endpoint", "kind.lfs"]);
    const remotesAndIdentity = [
      "gitView.remotes.title", "gitView.remotes.description", "gitView.hydration.identity",
      "gitView.hydration.authorizationNeeded", "gitView.identity.configChanged",
    ] as const;
    for (const locale of locales) {
      const dict: Partial<typeof english> = locale === "en" ? english : await (await fetch(CATALOG_URLS[locale])).json();
      const assertCopy = (key: keyof typeof english, localized: boolean) => {
        expect(dict[key]).toMatch(/\S/);
        if (localized) expect(dict[key]).not.toBe(english[key]);
      };
      if (locale !== "tr") {
        for (const key of context) assertCopy(`gitView.context.${key}`, false);
        for (const key of hydration) assertCopy(`gitView.hydration.${key}`, locale !== "en" && !untranslated.has(key));
      }
      for (const key of remotesAndIdentity) assertCopy(key, locale !== "en");
    }
  });
});

test("opening from the closed state shows the dialog, not only its open request", async () => {
  const id = `${unit}-closed`;
  const app = await openState(id);
  await app.waitFor(`id:${id}-trigger`);
  expect(app.shows(`id:${id}`)).toBe(false);
  await app.press(`id:${id}-trigger`);
  await app.waitFor(`id:${id}`);
});
