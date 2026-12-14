import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/provider-icon/react.dark.layout.json";
import reactLight from "../../units/provider-icon/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

const mark = (app: App, id: string) => app.accessibility(`id:${id}-mark`)?.name;
const toggle = (app: App, id: string) => app.accessibility(`id:${id}`);

describe("ProviderIcon", () => {
  test("draws the sprite the descriptor names, its filled mark when asked", async () => {
    const app = await openUnit("provider-icon");
    expect(mark(app, "provider-icon-github-line")).toBe("#oc-github");
    expect(mark(app, "provider-icon-github-fill")).toBe("#oc-github-fill");
    expect(mark(app, "provider-icon-gitlab-fill")).toBe("#oc-gitlab");
  });

  test("draws a served path when the sprite does not carry the mark, else the branch icon", async () => {
    const app = await openUnit("provider-icon");
    expect(mark(app, "provider-icon-acme-path")).toBe("path:M12 2L2 22h20L12 2z");
    expect(mark(app, "provider-icon-acme-broken-sprite-path")).toBe("path:M12 2L2 22h20L12 2z");
    expect(mark(app, "provider-icon-acme-broken-sprite")).toBe("#oc-git-branch");
    expect(mark(app, "provider-icon-acme-no-icon")).toBe("#oc-git-branch");
    expect(mark(app, "provider-icon-sourcehut")).toBe("#oc-git-branch");
  });

  test("the mark is decorative, hidden from assistive technologies", async () => {
    const app = await openUnit("provider-icon");
    for (const id of [
      "provider-icon-github-line",
      "provider-icon-github-fill",
      "provider-icon-acme-path",
      "provider-icon-acme-no-icon",
    ]) {
      expect(app.accessibility(`id:${id}-icon`)).toBe(null);
    }
  });

  test("each size state keeps its icon extent, the muted one included", async () => {
    const app = await openUnit("provider-icon");
    expect(app.layout("id:provider-icon-github-line-icon")?.width).toBe(16);
    expect(app.layout("id:provider-icon-github-muted-icon")?.width).toBe(14);
    expect(app.layout("id:provider-icon-github-small-icon")?.width).toBe(12);
  });

  test("the variant toggle swaps a filled mark, and a provider without one keeps its line mark", async () => {
    const app = await openUnit("provider-icon");
    expect(toggle(app, "provider-icon-github-line-variant-toggle")?.pressed).toBe("false");
    await app.press("id:provider-icon-github-line-variant-toggle");
    expect(toggle(app, "provider-icon-github-line-variant-toggle")?.pressed).toBe("true");
    expect(mark(app, "provider-icon-github-line")).toBe("#oc-github-fill");
    await app.press("id:provider-icon-github-line-variant-toggle");
    expect(mark(app, "provider-icon-github-line")).toBe("#oc-github");

    expect(toggle(app, "provider-icon-gitlab-fill-variant-toggle")?.pressed).toBe("true");
    await app.press("id:provider-icon-gitlab-fill-variant-toggle");
    expect(toggle(app, "provider-icon-gitlab-fill-variant-toggle")?.pressed).toBe("false");
    expect(mark(app, "provider-icon-gitlab-fill")).toBe("#oc-gitlab");
  });

  test("the tint toggle switches the muted state without changing the mark", async () => {
    const app = await openUnit("provider-icon");
    expect(toggle(app, "provider-icon-github-muted-tint-toggle")).toMatchObject({
      role: "button",
      label: "GitHub muted tint",
      pressed: "true",
    });
    await app.press("id:provider-icon-github-muted-tint-toggle");
    expect(toggle(app, "provider-icon-github-muted-tint-toggle")?.pressed).toBe("false");
    expect(mark(app, "provider-icon-github-muted")).toBe("#oc-github");
    expect(app.layout("id:provider-icon-github-muted-icon")?.width).toBe(14);
    await app.press("id:provider-icon-github-muted-tint-toggle");
    expect(toggle(app, "provider-icon-github-muted-tint-toggle")?.pressed).toBe("true");
  });

  test("Enter and Space toggle the focused control, Return leaves it", async () => {
    const app = await openUnit("provider-icon");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(mark(app, "provider-icon-github-line")).toBe("#oc-github");
    await app.keyboard.press("enter");
    expect(mark(app, "provider-icon-github-line")).toBe("#oc-github-fill");
    await app.keyboard.press("space");
    expect(mark(app, "provider-icon-github-line")).toBe("#oc-github");
  });

  test("Space switches the focused tint, Return leaves it", async () => {
    const app = await openUnit("provider-icon");
    for (let step = 0; step < 4; step += 1) await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(toggle(app, "provider-icon-github-muted-tint-toggle")?.pressed).toBe("true");
    await app.keyboard.press("space");
    expect(toggle(app, "provider-icon-github-muted-tint-toggle")?.pressed).toBe("false");
  });
});

for (const scheme of ["light", "dark"] as const) {
  test(`every state has the React height, fill and opacity (${scheme})`, async () => {
    const app = await openUnit("provider-icon", { colorScheme: scheme });
    expectReferenceBoxes(app, reference[scheme]);
  });
}
