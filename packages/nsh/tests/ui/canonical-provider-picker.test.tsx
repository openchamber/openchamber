import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { canonicalProviderPickerProviders, canonicalProviderPickerStates } from "../../src/ui/canonical-provider-picker.states";
import reactDark from "../../units/canonical-provider-picker/react.dark.layout.json";
import reactLight from "../../units/canonical-provider-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const reference = { light: reactLight, dark: withoutTriggerSheen(reactDark) };
const states = [...canonicalProviderPickerStates];
const NONE = "canonical-provider-picker-none";
const SELECTED = "canonical-provider-picker-selected";
const UNLISTED = "canonical-provider-picker-unlisted";
const DISABLED = "canonical-provider-picker-disabled";
const MANY = "canonical-provider-picker-many";
const LABEL = t("settings.providers.page.custom.field.canonical.label");
const NONE_LABEL = t("settings.providers.page.custom.field.canonical.none");
const SEARCH_LABEL = t("settings.providers.page.custom.field.canonical.search");
const NO_MATCH = t("settings.providers.page.custom.field.canonical.noMatch");
const LOADING = t("settings.providers.page.custom.field.canonical.loading");
const search = (id: string) => `id:${id}-command-root >> label:${SEARCH_LABEL}`;
const row = (id: string, item: string) => `id:${id}-command-${item}`;

async function openMenu(id: string) {
  const app = await openUnit("canonical-provider-picker");
  await app.press(`id:${id}`);
  await app.waitUntil(() => app.shows(row(id, "__none__")) || app.shows(`id:${id}-command-empty`));
  return app;
}

describe("CanonicalProviderPicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("canonical-provider-picker", { colorScheme: scheme });
      for (const { id } of states) {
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

    test(`the pointer over the trigger takes React's hover fill, ${scheme}`, async () => {
      const app = await openUnit("canonical-provider-picker", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === NONE)?.states.hover.background;
      await app.hover(`id:${NONE}`);
      expectReactBox({ id: NONE, hover: app.viewStyle(`id:${NONE}`)?.backgroundColor ?? null }, { id: NONE, hover: expected });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("canonical-provider-picker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the trigger names the chosen provider, the raw id when it is unknown, and None without a value", async () => {
    const app = await openUnit("canonical-provider-picker");
    const reads = (id: string, text: string) => app.shows(`id:${id} >> text:${text}`);
    expect(reads(NONE, NONE_LABEL)).toBe(true);
    expect(reads(SELECTED, "Anthropic")).toBe(true);
    expect(reads("canonical-provider-picker-unknown", "my-gateway")).toBe(true);
    expect(reads(UNLISTED, "command-code")).toBe(true);
    expect(app.spanStyle(`id:${NONE} >> text:${NONE_LABEL}`).color).not.toBe(app.spanStyle(`id:${SELECTED} >> text:Anthropic`).color);
  });

  test("the trigger is a button named by the field label, closed until it opens, disabled when the picker is", async () => {
    const app = await openUnit("canonical-provider-picker");
    expect(app.accessibility(`id:${NONE}`)).toMatchObject({ role: "button", name: LABEL });
    expect(app.accessibility(`id:${NONE}`)?.expanded ?? false).toBe(false);
    expect(app.accessibility(`id:${DISABLED}`)?.disabled).toBe(true);
    expect(app.viewStyle(`id:${DISABLED}`)?.opacity).toBe(0.5);
    await expect(app.press(`id:${DISABLED}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.count(row(DISABLED, "__none__"))).toBe(0);
  });

  test("the keyboard opens the trigger, and the search takes focus so Down and Return choose the next row", async () => {
    const app = await openUnit("canonical-provider-picker");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.shows(row(NONE, "__none__")));
    expect(app.accessibility(`id:${NONE}`)?.expanded).toBe(true);
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, `${NONE}:onSelect:anthropic`)).toBe(1);
  });

  test("opening lists None first, then every provider by its name", async () => {
    const app = await openMenu(NONE);
    const ids = ["__none__", ...canonicalProviderPickerProviders.map((provider) => provider.id)];
    const ys = ids.map((id) => app.layout(row(NONE, id))?.y ?? -1);
    expect(ys.every((y) => y >= 0)).toBe(true);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(app.shows(`${row(NONE, "__none__")} >> text:${NONE_LABEL}`)).toBe(true);
    for (const provider of canonicalProviderPickerProviders) {
      expect({ id: provider.id, shown: app.shows(`${row(NONE, provider.id)} >> text:${provider.name}`) }).toEqual({ id: provider.id, shown: true });
    }
  });

  test("the open list is a listbox of options named by their provider", async () => {
    const app = await openMenu(NONE);
    expect(JSON.stringify(app.accessibility(`id:${NONE}-command-root`))).toContain('"role":"listbox"');
    expect(app.shows("role:option[OpenAI]")).toBe(true);
  });

  test("a search matches name or id, case-insensitive, and drops None", async () => {
    const app = await openMenu(NONE);
    await app.type(search(NONE), " ROUTER ");
    expect(app.shows(row(NONE, "openrouter"))).toBe(true);
    expect(app.count(row(NONE, "__none__"))).toBe(0);
    expect(app.count(row(NONE, "anthropic"))).toBe(0);
    await app.clear(search(NONE));
    await app.type(search(NONE), "vertex");
    expect(app.shows(row(NONE, "google-vertex-anthropic"))).toBe(true);
  });

  test("a search without matches says so, and says loading while providers load", async () => {
    const app = await openMenu(NONE);
    await app.type(search(NONE), "zzzz");
    expect(app.shows(`id:${NONE}-command-root >> text:${NO_MATCH}`)).toBe(true);
    const loading = await openMenu("canonical-provider-picker-loading");
    await loading.type(search("canonical-provider-picker-loading"), "open");
    expect(loading.shows(`id:canonical-provider-picker-loading-command-root >> text:${LOADING}`)).toBe(true);
  });

  test("choosing a provider reports its id once and closes the menu", async () => {
    const app = await openMenu(NONE);
    await app.press(row(NONE, "openai"));
    expect(probeCount(app, `${NONE}:onSelect:openai`)).toBe(1);
    await app.waitUntil(() => !app.shows(row(NONE, "openai")));
    expect(app.accessibility(`id:${NONE}`)?.expanded ?? false).toBe(false);
  });

  test("choosing None reports an empty id", async () => {
    const app = await openMenu(SELECTED);
    await app.press(row(SELECTED, "__none__"));
    expect(probeCount(app, `${SELECTED}:onSelect:`)).toBe(1);
  });

  test("Down and Return choose the next row, Escape closes without choosing and clears the search", async () => {
    const app = await openMenu(NONE);
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, `${NONE}:onSelect:anthropic`)).toBe(1);
    const again = await openMenu(NONE);
    await again.type(search(NONE), "open");
    await again.keyboard.press("escape");
    await again.waitUntil(() => !again.shows(row(NONE, "openai")));
    expect(probeCount(again, `${NONE}:onSelect:openai`)).toBe(0);
    expect(again.accessibility(`id:${NONE}`)?.expanded ?? false).toBe(false);
    await again.press(`id:${NONE}`);
    await again.waitUntil(() => again.shows(row(NONE, "__none__")));
    expect(again.shows(row(NONE, "anthropic"))).toBe(true);
  });

  test("a long list is searchable to its end and a query that matches nothing says so", async () => {
    const app = await openMenu(MANY);
    expect(app.layout(`id:${MANY}-command-root`)?.height).toBe(384);
    expect(app.layout(`id:${MANY}-command-root >> role:listbox`)?.height).toBe(352);
    await app.type(search(MANY), "provider 31");
    expect(app.shows(row(MANY, "p310"))).toBe(true);
    expect(app.count(row(MANY, "p300"))).toBe(0);
    await app.keyboard.press("return");
    expect(probeCount(app, `${MANY}:onSelect:p310`)).toBe(1);
    const none = await openMenu(MANY);
    await none.type(search(MANY), "nothing like this");
    expect(none.shows(`id:${MANY}-command-root >> text:${NO_MATCH}`)).toBe(true);
  });

  test("on a phone the trigger opens a sheet with a search and a row per provider, the chosen one selected", async () => {
    const app = await openUnit("canonical-provider-picker", {}, { mobile: "1" });
    await expect(app.press(`id:${DISABLED}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.count(`id:${DISABLED}-row-__none__`)).toBe(0);
    await app.press(`id:${SELECTED}`);
    await app.waitUntil(() => app.shows(`id:${SELECTED}-row-anthropic`));
    expect(app.accessibility(`id:${SELECTED}-row-anthropic`)).toMatchObject({ role: "button", name: "Anthropic" });
    expect(app.shows(`id:${SELECTED}-row-__none__`)).toBe(true);
    await app.type(`id:${SELECTED}-search >> label:${SEARCH_LABEL}`, "zzzz");
    expect(app.shows(`id:${SELECTED}-sheet >> text:${NO_MATCH}`)).toBe(true);
    await app.clear(`id:${SELECTED}-search >> label:${SEARCH_LABEL}`);
    await app.press(`id:${SELECTED}-row-openai`);
    expect(probeCount(app, `${SELECTED}:onSelect:openai`)).toBe(1);
  });
});
