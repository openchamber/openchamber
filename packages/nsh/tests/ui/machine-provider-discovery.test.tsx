import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { OpenOptions } from "nsh/test";

import {
  discoveryError, discoveryModels, discoveryRetryError, machineProviderDiscoveryStates,
} from "../../src/ui/machine-provider-discovery.states";
import interactions from "../../units/machine-provider-discovery/interactions.json";
import reactDark from "../../units/machine-provider-discovery/react.dark.layout.json";
import reactLight from "../../units/machine-provider-discovery/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "machine-provider-discovery";
const base = `${unit}-base`;
const ready = `${unit}-ready`;
const loading = `${unit}-loading`;
const results = `${unit}-results`;
const narrowError = `${unit}-narrow-error`;
const rtl = `${unit}-rtl`;
const empty = `${unit}-empty`;
const labels = {
  url: "URL de base",
  key: "Clé API",
  submit: "Trouver les modèles",
  loading: "Recherche des modèles...",
  models: "Modèles trouvés",
  empty: "OpenCode n’affiche aucun modèle pour ce fournisseur.",
};

async function openDiscovery(options?: Omit<OpenOptions, "host">) {
  const app = await openUnit(unit, options);
  await app.waitUntil(() => app.accessibility(`id:${base}-submit`)?.name === labels.submit);
  return app;
}

describe("MachineProviderDiscovery", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill, and text in ${scheme}`, async () => {
      const app = await openDiscovery({ colorScheme: scheme });
      for (const { id, discovery } of machineProviderDiscoveryStates) {
        const parts = ["", "-frame", "-form", "-url-label", "-url", "-key-label", "-key", "-submit"];
        if (discovery?.status === "error") parts.push("-error");
        if (discovery?.status === "success") {
          if (discovery.models.length === 0) parts.push("-empty");
          else parts.push("-models", ...discovery.models.map((_, index) => `-model-${index}`));
        }
        for (const part of parts) {
          const testID = `${id}${part}`;
          const selector = `id:${testID}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`React fixture did not render ${testID}`);
          expect(app.count(selector)).toBe(1);
          expectReactBox({ testID, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { testID, fill: expected.background });
          expectReactBox({ id: expected?.testID, height: app.layout(selector)!.height }, { id: expected?.testID, height: expected.bounds.height });
          if (expected.text) expect(app.texts()).toContain(expected.text);
        }
      }
    });
  }

  test("fields and actions expose their names and disable only when required", async () => {
    const app = await openDiscovery();
    for (const { id, baseURL, discovery } of machineProviderDiscoveryStates) {
      const busy = discovery?.status === "loading";
      for (const field of ["url", "key"] as const) {
        expect(app.accessibility(`id:${id}-${field}`)).toMatchObject({
          name: labels[field], disabled: busy,
        });
        expect(app.value(`id:${id}-${field}`)).not.toBeNull();
      }
      expect(app.accessibility(`id:${id}-submit`)).toMatchObject({
        role: "button", name: busy ? labels.loading : labels.submit, disabled: busy || !baseURL,
      });
    }
    expect(app.accessibility(`id:${results}-models`)).toMatchObject({ role: "list", name: labels.models });
    expect(app.accessibility(`id:${narrowError}-error`)).toMatchObject({ role: "alert", name: discoveryError });
    expect(app.texts()).toContain(labels.empty);
    expect(app.count(`id:${empty}-models`)).toBe(0);
    expect(app.layout(`id:${rtl}-submit`)!.x).toBeGreaterThan(app.layout(`id:${rtl}-url`)!.x);
    for (const id of [base, loading]) {
      await expect(app.press(`id:${id}-submit`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `discover:${id}`)).toBe(0);
    }
    await expect(app.type(`id:${loading}-url`, "x")).rejects.toMatchObject({ message: `the input \`id:${loading}-url\` is not editable` });
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openDiscovery();
      const source = interaction.from;
      const button = `id:${source}-submit`;
      const restFill = app.viewStyle(button)?.backgroundColor;
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const submits = interaction.id.startsWith("submit-") && interaction.id !== "submit-invalid-url";
      const calls = submits || interaction.id === "pending-discovery" || interaction.id === "error-keeps-key" ? 1 : 0;
      expect(probeCount(app, `discover:${source}`)).toBe(calls);
      expect(probeCount(app, `scoped:${source}`)).toBe(calls);
      if (submits) {
        expect(app.value(`id:${source}-key`)).toBe("");
        for (const { id } of discoveryModels) expect(app.shows(`id:${source}-models >> text:${id}`)).toBe(true);
      }

      switch (interaction.id) {
        case "submit-from-key":
          expect(probeCount(app, `trimmed:${source}`)).toBe(1);
          break;
        case "tab-to-submit":
        case "hover-submit": {
          const hover = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${ready}-submit`)!.states.hover.background;
          expect(app.viewStyle(button)?.backgroundColor).not.toBe(restFill);
          expectReactBox({ id: button, hover: app.viewStyle(button)?.backgroundColor ?? null }, { id: button, hover });
          break;
        }
        case "hover-url": {
          const field = `${source}-url`;
          const hover = reactLight.nodes.find((node: { testID: string | null }) => node.testID === field)!.states.hover.background;
          expectReactBox({ id: field, hover: app.viewStyle(`id:${field}`)?.backgroundColor ?? null }, { id: field, hover });
          break;
        }
        case "pending-discovery":
          expect(app.accessibility(button)).toMatchObject({ disabled: true, name: labels.loading });
          expect(app.accessibility(`id:${source}-key`)?.disabled).toBe(true);
          expect(app.accessibility(`id:${source}-url`)?.disabled).toBe(true);
          await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `discover:${source}`)).toBe(1);
          break;
        case "submit-invalid-url":
          expect(app.count(`id:${source}-models`)).toBe(0);
          expect(app.count(`id:${source}-error`)).toBe(0);
          expect(app.accessibility(button)?.disabled).toBe(false);
          break;
        case "error-keeps-key":
          await app.waitUntil(() => app.texts().includes(discoveryRetryError));
          expect(app.value(`id:${source}-key`)).toBe("fixture-key");
          expect(app.texts()).not.toContain(discoveryError);
          break;
        case "url-edit-clears-error":
          expect(app.count(`id:${source}-error`)).toBe(0);
          break;
        case "url-edit-clears-models":
          expect(app.count(`id:${source}-models`)).toBe(0);
          break;
      }
    });
  }
});
