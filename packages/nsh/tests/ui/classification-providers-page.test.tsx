import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { CLASSIFICATION_FRAME } from "../../src/ui/classification-providers-page.states";
import reactLight from "../../units/classification-providers-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const frame = { width: CLASSIFICATION_FRAME.width, height: CLASSIFICATION_FRAME.height };

describe("ClassificationProvidersPage", () => {
  test("shows React's texts", async () => {
    const app = await openUnit("classification-providers-page", frame);
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("loads the routing state once on open", async () => {
    const app = await openUnit("classification-providers-page", frame);
    expect(probeCount(app, "load")).toBe(1);
  });

  test("a new routing snapshot with the same load does not load again", async () => {
    const app = await openUnit("classification-providers-page", frame);
    await app.press("id:classification-source-gemini");
    expect(probeCount(app, "source:gemini")).toBe(1);
    expect(probeCount(app, "load")).toBe(1);
  });

  test("a fallback says which provider is used instead", async () => {
    const app = await openUnit("classification-providers-page", frame);
    expect(app.texts()).toContain(t("settings.classification.status.fallback", { provider: "OpenCode Zen" }));
  });

  test("a usable source is picked once; a source without its key says so and offers its provider", async () => {
    const app = await openUnit("classification-providers-page", frame);
    await app.press("id:classification-source-gemini");
    expect(probeCount(app, "source:gemini")).toBe(1);
    expect(app.texts().join("\n")).toContain(t("settings.classification.source.zenKey.missing"));
    await app.press(`text:${t("settings.classification.source.openProvider", { provider: "OpenRouter" })}`).catch(() => undefined);
    await app.press(`text:${t("settings.classification.source.openProvider", { provider: "OpenCode Zen" })}`);
    expect(probeCount(app, "provider:opencode")).toBe(1);
  });

  test("the token is saved once, trimmed, and the stored Gemini key can be removed", async () => {
    const app = await openUnit("classification-providers-page", frame);
    expect(app.enabled("id:classification-token-save")).toBe(false);
    await app.type("id:classification-token-input", "  tok-123 ");
    await app.press("id:classification-token-save");
    await app.waitUntil(() => probeCount(app, "token:tok-123") === 1);
    expect(app.count("id:classification-token-remove")).toBe(0);
    await app.press("id:classification-gemini-remove");
    await app.waitUntil(() => probeCount(app, "gemini:clear") === 1);
  });

  test("enterprise mode leaves only off and the custom endpoint, with no keys", async () => {
    const app = await openUnit("classification-providers-page", frame, { locked: "true" });
    expect(app.texts()).toContain(t("settings.classification.status.enterprise"));
    expect(app.count("id:classification-source-openrouter")).toBe(0);
    expect(app.count("id:classification-token-input")).toBe(0);
  });
});
