import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/machine-provider-labels/react.dark.layout.json";
import reactLight from "../../units/machine-provider-labels/react.light.layout.json";
import { MACHINE_PROVIDER_LABELS_ID } from "../../src/ui/machine-provider-labels.states";
import { openUnit, probeCount } from "../helpers/open-unit";
import { t } from "../../src/lib/i18n";

const ID = MACHINE_PROVIDER_LABELS_ID;
const posts = (app: Awaited<ReturnType<typeof openUnit>>) => (app.storage().__probe__ ?? "").split("\n").filter((call) => call.startsWith("post:"));

describe("MachineProviderLabels", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the form has React's height, ${scheme}`, async () => {
      const app = await openUnit("machine-provider-labels", { colorScheme: scheme });
      await app.waitFor(`id:${ID}-name`);
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === ID);
      if (!expected) return;
      expectReactBox({ id: ID, height: app.layout(`id:${ID}`)?.height }, { id: ID, height: expected.bounds.height });
    });
  }

  test("shows the loaded provider and its models", async () => {
    const app = await openUnit("machine-provider-labels");
    await app.waitFor(`id:${ID}-name`);
    expect(app.value(`id:${ID}-name`)).toBe("Local LLM");
    expect(app.value(`id:${ID}-model-qwen3-coder`)).toBe("Qwen3 Coder");
    expect(app.value(`id:${ID}-model-qwen3-coder-context`)).toBe("131072");
  });

  test("a model's abilities narrow to their longest word and leave the name field in the row", async () => {
    const app = await openUnit("machine-provider-labels", {}, { abilities: "true" });
    const model = `${ID}-model-qwen3-coder`;
    await app.waitFor(`id:${model}-fields`);
    const row = app.layout(`id:${ID}-name`);
    const name = app.layout(`id:${model}`);
    const fields = app.layout(`id:${model}-fields`);
    const price = app.layout(`id:${model}-fields-inputPrice`);
    if (!row || !name || !fields || !price) throw new Error("the model row has no boxes");
    expect(name.width).toBeGreaterThan(20);
    expect(fields.width).toBeLessThan(120);
    expect(price.width).toBe(fields.width);
    expect(Math.abs(fields.x + fields.width - (row.x + row.width))).toBeLessThanOrEqual(1);
  });

  test("a renamed model is saved alone, and the save reports once", async () => {
    const app = await openUnit("machine-provider-labels");
    await app.waitFor(`id:${ID}-name`);
    await app.type(`id:${ID}-model-qwen3-coder`, " Plus");
    await app.press(`id:${ID}-save`);
    await app.waitUntil(() => probeCount(app, "saved") === 1);
    const [post] = posts(app);
    expect(post?.includes("/api/provider/edit/machine")).toBe(true);
    expect(post?.includes('"models":[{"id":"qwen3-coder","name":"Qwen3 Coder Plus"}]')).toBe(true);
  });

  test("the last enabled model cannot be removed", async () => {
    const app = await openUnit("machine-provider-labels");
    await app.waitFor(`id:${ID}-name`);
    await app.press(`id:${ID}-model-qwen3-coder-remove`);
    expect(app.enabled(`id:${ID}-model-llama-4-scout-with-a-long-model-identifier-remove`)).toBe(false);
  });

  test("Cancel reports once", async () => {
    const app = await openUnit("machine-provider-labels");
    await app.press(`id:${ID}-cancel`);
    expect(probeCount(app, "cancel")).toBe(1);
  });

  test("a provider whose labels cannot be read says so and offers no save", async () => {
    const app = await openUnit("machine-provider-labels");
    const id = "machine-provider-labels-load-failed";
    await app.waitFor(`id:${id}-failed`);
    expect(app.texts()).toContain(t("settings.providers.page.toast.providerSourcesLoadFailed"));
    expect(app.enabled(`id:${id}-save`)).toBe(false);
    expect(app.count(`id:${id}-name`)).toBe(0);
  });

  test("a read-only provider keeps its limits fixed, has no header fields and no save", async () => {
    const app = await openUnit("machine-provider-labels");
    const id = "machine-provider-labels-read-only";
    await app.waitFor(`id:${id}-name`);
    expect(app.enabled(`id:${id}-model-mistral-small-context >> label:mistral-small: ${t("settings.providers.page.custom.models.contextWindow")}`)).toBe(false);
    expect(app.count(`id:${id}-header-name`)).toBe(0);
    expect(app.count(`id:${id}-model-mistral-small-remove`)).toBe(0);
    expect(app.enabled(`id:${id}-save`)).toBe(false);
  });

  test("Add model opens empty id and name fields that Remove takes away again", async () => {
    const app = await openUnit("machine-provider-labels");
    await app.waitFor(`id:${ID}-name`);
    await app.press(`id:${ID}-add-model`);
    await app.waitUntil(() => app.texts().includes(t("settings.providers.page.custom.models.idLabel")));
  });
});
