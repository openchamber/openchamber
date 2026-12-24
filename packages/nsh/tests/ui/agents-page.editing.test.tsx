import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

describe("AgentsPage editing", () => {
  const part = (name: string) => `id:agents-page-loaded-${name}`;
  const editing = (write = "") => openUnit("agents-page", {}, { controls: "1", write });
  const description = part("description-input");
  const pattern = part("permissions-row-edit-pattern-0-input");
  const addPattern = async (app: App) => {
    await app.press(part("permissions-row-edit-toggle"));
    await app.press(part("permissions-row-edit-add-rule"));
    await app.type(pattern, "src/**");
  };

  test("an agents refetch keeps a permission pattern and a description that are not saved yet", async () => {
    const app = await editing("slow");
    await addPattern(app);
    await app.press("id:agents-page-refetch");
    await app.type(pattern, "/*.ts");
    expect(app.value(pattern)).toBe("src/**/*.ts");
    await app.clear(description);
    await app.type(description, "Half");
    await app.press("id:agents-page-refetch");
    await app.type(description, " typed");
    expect(app.value(description)).toBe("Half typed");
  });

  test("leaving a permission pattern saves it", async () => {
    const app = await editing();
    await addPattern(app);
    await app.keyboard.press("tab");
    const saved = `agents-page-loaded:write:reviewer:${JSON.stringify([{ action: "edit", resource: "src/**", effect: "allow" }])}`;
    await app.waitUntil(() => probeCount(app, saved) === 1);
  });

  for (const field of ["description", "system"]) {
    test(`a ${field} edit is saved when leaving it opens another agent`, async () => {
      const app = await editing();
      const input = part(field === "description" ? "description-input" : field);
      await app.clear(input);
      await app.type(input, "Quick");
      await app.type("id:agents-page-focus-other", "x");
      const saved = `agents-page-loaded:write:reviewer:${field}:Quick`;
      await app.waitUntil(() => probeCount(app, saved) === 1);
      expect(probeCount(app, `agents-page-loaded:write:other:${field}:Quick`)).toBe(0);
    });
  }

  test("an edit queued behind a running save is written to its own agent after another one opens", async () => {
    const app = await editing("slow");
    await app.clear(description);
    await app.type(description, "First");
    await app.keyboard.press("tab");
    await app.waitUntil(() => probeCount(app, "agents-page-loaded:write:reviewer:First") === 1);
    await app.clear(description);
    await app.type(description, "Second");
    await app.keyboard.press("tab");
    expect(probeCount(app, "agents-page-loaded:write:reviewer:Second")).toBe(0);
    await app.press("id:agents-page-open-other");
    await app.press("id:agents-page-release");
    await app.waitUntil(() => probeCount(app, "agents-page-loaded:write:reviewer:Second") === 1);
    expect(probeCount(app, "agents-page-loaded:write:other:Second")).toBe(0);
  });
});
