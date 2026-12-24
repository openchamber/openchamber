import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { projectRepositorySectionStates } from "../../src/ui/project-repository-section.states";
import reactDark from "../../units/project-repository-section/react.dark.layout.json";
import reactLight from "../../units/project-repository-section/react.light.layout.json";
import { heightAroundTexts } from "../helpers/wrapped-text";
import { openUnit } from "../helpers/open-unit";

describe("ProjectRepositorySection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("project-repository-section", { colorScheme: scheme });
      await app.waitFor("id:project-repository-section-shared-unknown");
      for (const { id, sharedProjects } of projectRepositorySectionStates) {
        const description = `${id}-description`;
        const descriptionOfReact = react.nodes.find((node: { testID: string | null }) => node.testID === description);
        // The test host wraps the description into other lines than React, so the boxes are compared around it.
        const around = (height: number | undefined, text: number | undefined) => descriptionOfReact ? heightAroundTexts(height, [{ height: text, line: 18 }]) : height;
        const contentCount = sharedProjects === undefined ? 0 : 1;
        for (const [part, count] of [[`${id}-frame`, 1], [id, contentCount], [`${id}-description`, contentCount]] as const) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          const selector = `id:${part}`;
          expect({ part, react: Number(Boolean(expected)), native: app.count(selector) }).toEqual({
            part, react: count, native: expected && expected.bounds.height > 0 ? count : 0,
          });
          // The test host lists no view without height; React keeps an empty frame of 0 px.
          if (!expected || expected.bounds.height === 0) continue;

          expectReactBox({ id: expected?.testID, part, height: around(app.layout(selector)?.height, app.layout(`id:${description}`)?.height), fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: expected?.testID, part, height: around(expected.bounds.height, descriptionOfReact?.bounds.height), fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("project-repository-section");
    await app.waitFor("id:project-repository-section-shared-unknown");
    const expected = reactLight.nodes.filter((node: { text?: string | null }) => node.text);
    expect(expected.length).toBeGreaterThan(0);
    const texts = app.texts();
    for (const node of expected) expect(texts).toContain(node.text);
    expect(texts).toContain("Partagé avec d'autres copies");
  });

  test("leaves unshared, non-Git, loading and failed checkouts out of Settings", async () => {
    const app = await openUnit("project-repository-section", {}, { english: "true" });
    await app.waitFor("id:project-repository-section-shared-unknown");
    for (const { id, sharedProjects } of projectRepositorySectionStates) {
      if (sharedProjects !== undefined) continue;
      expect({ id, height: app.layout(`id:${id}-frame`)?.height ?? 0, visible: app.count(`id:${id}`) }).toEqual({
        id, height: 0, visible: 0,
      });
    }
  });

  test("names the shared checkouts in order and leaves the Git remote private", async () => {
    const app = await openUnit("project-repository-section", {}, { english: "true" });
    await app.waitFor("id:project-repository-section-shared-unknown");
    const heading = "Shared with other checkouts";
    expect(app.accessibility(`id:project-repository-section-shared-unknown >> role:header[${heading}]`)).toMatchObject({
      role: "header",
      name: heading,
    });

    for (const { id, sharedProjects } of projectRepositorySectionStates) {
      if (sharedProjects === undefined) continue;
      const description = `Notes, todos, plans, memory, project setup and environment variables here are shared with ${sharedProjects}: they are checkouts of the same repository.`;
      expect(app.accessibility(`id:${id}-description`)?.name).toBe(description);
    }
    expect(app.texts().join("\n")).not.toContain("github.com/acme/app");
    expect(app.texts().join("\n")).not.toContain("github.com/other/app");
    expect(app.count("role:button")).toBe(0);
    expect(app.count("role:link")).toBe(0);
  });
});
