import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { usageMachineID, usageModelNames } from "../../src/ui/usage-page.states";
import reactDark from "../../units/usage-page/react.dark.layout.json";
import reactLight from "../../units/usage-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (only: string) => openUnit("usage-page", {}, { only });
const provider = "id:usage-page-provider-windows";
const consoleBudgets = "id:usage-page-console-budgets";
const checkboxLabel = t("settings.usage.page.options.showInWorkStatusAria");

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the quota frame and account attribution match React in ${colorScheme}`, async () => {
    const app = await openUnit("usage-page", { colorScheme });
    const node = reference.nodes.find((item: { testID: string | null }) => item.testID === "usage-page-frame");
    expect(!!node).toBe(true);
    expectReactBox({ id: node?.testID, height: app.layout("id:usage-page-frame")?.height }, { id: node?.testID, height: node?.bounds.height });
    expectReactBox({ id: "usage-page-frame", fill: app.viewStyle("id:usage-page-frame")?.backgroundColor ?? null }, {
      id: "usage-page-frame", fill: node?.background ?? null,
    });
    for (const label of ["Personal Go key", "Acme Console"]) {
      expect(reference.nodes.some((item: { text?: string }) => item.text?.includes(label))).toBe(true);
      expect(app.texts().some((text) => text.includes(label))).toBe(true);
    }
  });
}

test("the Go meter and Console budget retain their own account and value", async () => {
  const app = await open("sources");
  expect(app.shows(`${provider} >> text:Personal Go key`)).toBe(true);
  expect(app.shows(`${provider} >> text:Acme Console`)).toBe(false);
  expect(app.shows(`${consoleBudgets} >> text:Acme Console`)).toBe(true);
  expect(app.shows(`${consoleBudgets} >> text:Personal Go key`)).toBe(false);
  expect(app.accessibility(`${provider} >> role:progressbar`)?.value).toBe("25%");
  expect(app.accessibility(`${consoleBudgets} >> role:progressbar`)?.value).toBe("20%");
  expect(app.shows("id:usage-page >> role:heading >> text:Personal Go key")).toBe(false);
});

test("the work status checkbox persists the resulting provider list", async () => {
  const app = await open("sources");
  const row = "id:usage-page-work-status";
  const checkbox = `${row} >> role:checkbox`;
  expect(app.accessibility(checkbox)).toMatchObject({ role: "checkbox", name: checkboxLabel, checked: "true" });
  await app.press(row);
  expect(probeCount(app, 'usage-page:dropdown:["opencode-go",false]')).toBe(1);
  expect(probeCount(app, 'usage-page:persist:{"usageDropdownProviders":[]}')).toBe(1);
  expect(app.accessibility(checkbox)?.checked).toBe("false");
});

test("collapsing an expanded model family hides its models and keeps the toggle state", async () => {
  const app = await open("models");
  const toggle = "id:usage-page-family-other";
  const [first, second] = usageModelNames;
  const model = (name: string) => `id:usage-page-model-${name} >> role:checkbox`;
  expect(app.accessibility(toggle)?.role).toBe("button");
  expect(app.accessibility(model(first))).toMatchObject({ checked: "true", disabled: true });
  await app.press(toggle);
  await app.waitUntil(() => !app.shows(`text:${second}`));
  await app.press(toggle);
  await app.press(model(second));
  expect(probeCount(app, `usage-page:models:${JSON.stringify(["opencode-go", [first, second]])}`)).toBe(1);
  expect(app.accessibility(model(first))?.disabled).toBe(false);
  expect(app.accessibility(model(second))?.checked).toBe("true");
});

test("a stale refresh retains existing meters and says why", async () => {
  const app = await open("stale");
  expect(app.texts()).toContain(t("header.services.usageRefreshFailedStale", { error: "Quota read timed out" }));
  expect(app.accessibility(`${provider} >> role:progressbar`)?.value).toBe("25%");
});

test("an unavailable machine can be retried by its own identity", async () => {
  const app = await open("offline");
  const retry = `label:${t("settings.machineUnavailable.retry")}`;
  expect(app.accessibility(retry)?.role).toBe("button");
  await app.press(retry);
  expect(probeCount(app, `usage-page:retry:${JSON.stringify(usageMachineID)}`)).toBe(1);
});

test("a window shows its value and a budget shows its reset date", async () => {
  const app = await open("sources");
  expect(app.shows(`${provider} >> text:25%`)).toBe(true);
  expect(app.texts().some((text) => /^Resets .*\d/.test(text))).toBe(true);
});
