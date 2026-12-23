import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { loadError, passkeySettingsStates, renamedLabel, resetError, statusError } from "../../src/ui/passkey-settings.states";
import interactions from "../../units/passkey-settings/interactions.json";
import reactDark from "../../units/passkey-settings/react.dark.layout.json";
import reactLight from "../../units/passkey-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const reference = { light: reactLight, dark: reactDark };
const base = "passkey-settings-base";
const empty = "passkey-settings-empty";
const desktop = `${base}-key-desktop`;
const rename = "Перейменувати";
const selector = (id: string) => `id:${id}`;

async function openSettings(scheme: "light" | "dark" = "light") {
  const app = await openUnit("passkey-settings", { colorScheme: scheme });
  await app.waitFor(selector(`${desktop}-name`));
  await app.waitFor(selector("passkey-settings-editing-key-editing-edit"));
  await app.waitFor(selector("passkey-settings-renaming-key-renaming-edit"));
  return app;
}

async function play(app: App, scenario: typeof interactions[number]) {
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("type" in step && step.type) await app.type(selector(step.type), step.text);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

function button(app: App, id: string, name: string, disabled: boolean) {
  expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name, disabled });
}

describe("PasskeySettings", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React height and fill, ${scheme}`, async () => {
      const app = await openSettings(scheme);
      for (const { id } of passkeySettingsStates) {
        const expected = reference[scheme].nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expectReactBox({
          id, height: app.layout(selector(id))?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null,
        }, { id, height: expected.bounds.height, fill: expected.background });
      }
    });

    test(`hover on each button uses the React fill, ${scheme}`, async () => {
      const app = await openSettings(scheme);
      for (const scenario of interactions.filter(({ id }) => id.includes("-hover-"))) {
        const step = scenario.steps[0];
        if (!step || !("hover" in step) || !step.hover) throw new Error(`Missing hover target for ${scenario.id}`);
        const target = step.hover;
        const node = reference[scheme].nodes.find((entry: { testID: string | null }) => entry.testID === target);
        expect(node).toBeDefined();
        await play(app, scenario);
        expectReactBox({ id: target, hover: app.viewStyle(selector(target))?.backgroundColor ?? null }, {
          id: target, hover: node.states.hover.background,
        });
      }
    });
  }

  test("shows the translated React texts, timestamps and load error", async () => {
    const app = await openSettings();
    const texts = app.texts();
    const expected = reactLight.nodes.map((node: { text: string | null }) => node.text).filter(Boolean);
    expect(expected.length).toBeGreaterThan(0);
    for (const text of expected) expect(texts).toContain(text);
    expect(texts).toContain(loadError);
    expect(texts).toContain("Додано Ніколи не використовувався");
    expect(texts.some((text) => text.startsWith("Останній використаний") && text.includes("15:04"))).toBe(true);
  });

  test("every control exposes its translated name and whether it is disabled", async () => {
    const app = await openSettings();
    for (const state of passkeySettingsStates) {
      const { id, pending } = state;
      const loading = state.status === "loading" || state.list === "loading";
      const registering = pending === "register";
      const resetting = pending === "reset";
      button(app, `${id}-${registering ? "cancel-setup" : "add"}`,
        registering ? "Скасувати налаштування ключа доступу" : "Додати ключ доступу", loading || resetting);
      button(app, `${id}-${resetting ? "signing-out" : "reset"}`,
        resetting ? "Вихід…" : "Вийти всюди", loading || registering || resetting);
      state.passkeys?.forEach((passkey, index) => {
        const row = `${id}-key-${passkey.id}`;
        const editing = index === 0 && (pending === "edit" || pending === "rename");
        const removing = index === 0 && pending === "revoke";
        if (editing) {
          expect(app.accessibility(`${selector(`${row}-edit`)} >> label:${rename}`))
            .toMatchObject({ name: rename, disabled: pending === "rename" });
          expect(app.value(selector(`${row}-edit`))).toBe(passkey.customLabel);
        } else {
          button(app, `${row}-rename`, rename, pending === "rename");
        }
        button(app, `${row}-${removing ? "removing" : "delete"}`, removing ? "Видалення…" : "Видалити", removing);
      });
    }
  });

  test("disabled controls do not submit operations", async () => {
    const app = await openSettings();
    const disabled = [
      ["passkey-settings-loading-add", "passkey-settings-loading:register", 0],
      ["passkey-settings-loading-reset", "passkey-settings-loading:reset", 0],
      ["passkey-settings-registering-reset", "passkey-settings-registering:reset", 0],
      ["passkey-settings-resetting-add", "passkey-settings-resetting:register", 0],
      ["passkey-settings-resetting-signing-out", "passkey-settings-resetting:reset", 1],
      ["passkey-settings-revoking-key-removal-removing", "passkey-settings-revoking:delete:removal", 1],
      ["passkey-settings-renaming-key-other-rename", "passkey-settings-renaming:rename:other:", 0],
    ] as const;
    for (const [id, action, count] of disabled) {
      await expect(app.press(selector(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, action)).toBe(count);
    }
    const edit = selector("passkey-settings-renaming-key-renaming-edit");
    await expect(app.type(edit, "new")).rejects.toMatchObject({ message: `the input \`${edit}\` is not editable` });
    expect(app.value(edit)).toBe(" Laptop key ");
    expect(probeCount(app, "passkey-settings-renaming:rename:renaming: Laptop key ")).toBe(1);
  });

  test("a paste across the rename limit never submits half an emoji", async () => {
    const app = await openSettings();
    const label = "a".repeat(119);
    await app.press(selector(`${desktop}-rename`));
    await app.paste(selector(`${desktop}-edit`), { text: `${label}😀` });
    await app.submit(selector(`${desktop}-edit`));
    await app.waitFor(selector(`${desktop}-name`));
    expect(probeCount(app, `${base}:rename:desktop:${label}`)).toBe(1);
    expect(app.texts()).toContain(label);
  });

  for (const scenario of interactions.filter(({ id }) => !id.includes("-hover-"))) {
    test(scenario.id, async () => {
      const app = await openSettings();
      await play(app, scenario);
      switch (scenario.id) {
        case "passkey-settings-rename-open":
        case "passkey-settings-rename-keyboard":
          expect(app.value(selector(`${desktop}-edit`))).toBe("");
          expect(app.accessibility(`${selector(`${desktop}-edit`)} >> label:${rename}`)?.name).toBe(rename);
          expect(app.shows(selector(`${desktop}-rename`))).toBe(false);
          break;
        case "passkey-settings-rename-enter":
        case "passkey-settings-rename-tab":
          expect(app.texts()).toContain(renamedLabel);
          expect(app.texts()).not.toContain("Security key");
          expect(probeCount(app, `${base}:rename:desktop:${renamedLabel}`)).toBe(1);
          break;
        case "passkey-settings-rename-escape":
          expect(app.texts()).toContain("Security key");
          expect(probeCount(app, `${base}:rename:desktop:${renamedLabel}`)).toBe(0);
          break;
        case "passkey-settings-rename-unchanged":
          expect(app.texts()).toContain("Personal phone");
          expect(probeCount(app, `${base}:rename:phone:Personal phone`)).toBe(0);
          break;
        case "passkey-settings-deleted":
        case "passkey-settings-delete-keyboard":
          await app.waitUntil(() => !app.shows(selector(desktop)));
          expect(app.shows(selector(desktop))).toBe(false);
          expect(app.texts()).toContain("Personal phone");
          expect(probeCount(app, `${base}:delete:desktop`)).toBe(1);
          expect(probeCount(app, `${base}:delete:phone`)).toBe(0);
          break;
        case "passkey-settings-delete-refresh-failed":
          expect(app.texts()).toContain(statusError);
          expect(app.texts()).toContain("Personal phone");
          expect(probeCount(app, `${base}:delete:phone`)).toBe(1);
          expect(app.enabled(selector(`${base}-key-phone-delete`))).toBe(true);
          break;
        case "passkey-settings-start-setup":
        case "passkey-settings-cancel-setup":
          expect(probeCount(app, `${empty}:register`)).toBe(1);
          expect(probeCount(app, `${empty}:cancel`)).toBe(scenario.id.endsWith("cancel-setup") ? 1 : 0);
          expect(app.enabled(selector(`${empty}-reset`))).toBe(scenario.id.endsWith("cancel-setup"));
          break;
        case "passkey-settings-setup-keyboard":
          expect(probeCount(app, `${base}:register`)).toBe(1);
          expect(probeCount(app, `${base}:cancel`)).toBe(1);
          expect(app.enabled(selector(`${base}-reset`))).toBe(true);
          break;
        case "passkey-settings-reset-failed":
        case "passkey-settings-reset-keyboard":
          expect(app.texts()).toContain(resetError);
          expect(probeCount(app, `${base}:reset`)).toBe(1);
          expect(probeCount(app, `${base}:reload`)).toBe(0);
          expect(app.enabled(selector(`${base}-reset`))).toBe(true);
          break;
        case "passkey-settings-password-warning":
          expect(app.texts()).toContain("Увімкніть блокування UI паролем, перш ніж додавати ключі доступу.");
          expect(probeCount(app, "passkey-settings-password:register")).toBe(0);
          break;
        case "passkey-settings-focus-delete":
          expect(app.shows(selector(`${desktop}-edit`))).toBe(false);
          // React's keyboard focus lays the same tint over the button as hover does.
          expectReactBox({ id: `${desktop}-delete`, hover: app.viewStyle(selector(`${desktop}-delete`))?.backgroundColor ?? null }, {
            id: `${desktop}-delete`,
            hover: reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${desktop}-delete`)?.states?.hover?.background,
          });
          break;
        default:
          throw new Error(`Missing behavior assertion for ${scenario.id}`);
      }
    });
  }
});
