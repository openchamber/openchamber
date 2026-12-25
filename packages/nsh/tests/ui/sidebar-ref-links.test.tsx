import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sidebarRefLinksStates } from "../../src/ui/sidebar-ref-links.states";
import interactions from "../../units/sidebar-ref-links/interactions.json";
import reactDark from "../../units/sidebar-ref-links/react.dark.layout.json";
import reactLight from "../../units/sidebar-ref-links/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "sidebar-ref-links";
const base = `${unit}-base`;
const issue = `${base}-outside`;
const tracker = `${base}-tracker`;
const disabled = `${base}-disabled`;
const url = "https://github.com/dotnet/runtime/issues/118826";
const trackerUrl = "https://linear.app/acme/issue/ENG-1";
const event = { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
const issueCall = JSON.stringify([url, "/refs/outside", event]);
const trackerCall = JSON.stringify([trackerUrl, "/refs/outside", event]);

async function openLinks(...args: [options?: Parameters<typeof openUnit>[1], params?: Parameters<typeof openUnit>[2]]) {
  const app = await openUnit(unit, ...args);
  await app.waitUntil(() => app.count(`id:${issue}-repository`) === 1 && app.count(`id:${unit}-narrow-outside-repository`) === 1);
  return app;
}

function checkCalls(app: App, issueCount: number, trackerCount: number) {
  expect(probeCount(app, issueCall)).toBe(issueCount);
  expect(probeCount(app, trackerCall)).toBe(trackerCount);
  expect(probeCount(app, "parent")).toBe(0);
}

describe("SidebarRefLinks", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state and row has React's height, fill and text (${scheme})`, async () => {
      const app = await openLinks({ colorScheme: scheme });
      await app.waitUntil(() => app.texts().includes("· مكتملة"));
      const ids = sidebarRefLinksStates.flatMap(({ id, items }) =>
        [`${id}-frame`, id, ...items.map(({ key }) => `${id}-${key}`)]);
      for (const id of ids) {
        expect(react.nodes.some((node: ReferenceNode) => node.testID === id)).toBe(true);
        expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: id.startsWith(`${unit}-empty`) ? 0 : 1 });
      }
      expectHeightsAndFills(app, react, ids);
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("names only known outside repositories, between the reference and its status", async () => {
    const app = await openLinks();
    expect(app.accessibility(`id:${issue}`)?.name).toBe("#118826 · dotnet/runtime · Completed Measured allocations randomly zero");
    for (const state of ["owned", "pending", "failed", "no-directory"]) {
      const id = `${unit}-${state}-outside`;
      expect(app.count(`id:${id}-repository`)).toBe(0);
      expect(app.accessibility(`id:${id}`)?.name).toBe("#118826 · Completed Measured allocations randomly zero");
    }
    expect(app.count(`id:${tracker}-repository`)).toBe(0);
    expect(app.accessibility(`id:${tracker}`)?.name).toBe("ENG-1");
    expect(app.count(`id:${unit}-empty-outside`)).toBe(0);
  });

  test("a long repository is cut short and leaves the status inside the row", async () => {
    const app = await openLinks();
    const row = app.layout(`id:${unit}-narrow-outside`);
    const repository = app.layout(`id:${unit}-narrow-outside-repository`);
    const status = app.layout(`id:${unit}-narrow-outside-status`);
    if (!row || !repository || !status) throw new Error("the narrow row is not drawn");
    expect(repository.width).toBeGreaterThan(0);
    expect(repository.x + repository.width).toBeLessThanOrEqual(status.x);
    expect(status.x + status.width).toBeLessThanOrEqual(row.x + row.width);
  });

  test("names every button from its visible parts and reports when no link is available", async () => {
    const app = await openLinks();
    await app.waitUntil(() => app.texts().includes("· مكتملة"));
    for (const { id, items, outsideRepositories, direction } of sidebarRefLinksStates) {
      for (const item of items) {
        const repository = outsideRepositories?.get(item.key);
        const status = item.completed ? direction === "rtl" ? "مكتملة" : "Completed" : item.status;
        const name = [item.label, repository && `· ${repository}`, status && `· ${status}`, item.title].filter(Boolean).join(" ");
        expect(app.accessibility(`id:${id}-${item.key}`)).toMatchObject({ role: "button", name, disabled: !item.url });
      }
    }
  });

  test("pressing a row passes the URL, directory and modifiers once, without pressing the parent", async () => {
    const app = await openLinks();
    for (const { id, items, directory } of sidebarRefLinksStates) {
      for (const item of items) {
        if (!item.url) continue;
        const call = JSON.stringify([item.url, directory, event]);
        const before = probeCount(app, call);
        await app.press(`id:${id}-${item.key}`);
        expect(probeCount(app, call)).toBe(before + 1);
      }
    }
    await app.keyboard.down("ctrl+shift");
    await app.press(`id:${issue}`);
    await app.keyboard.up("ctrl+shift");
    expect(probeCount(app, JSON.stringify([url, "/refs/outside", { ...event, ctrlKey: true, shiftKey: true }]))).toBe(1);
    expect(probeCount(app, "parent")).toBe(0);
  });

  test("opens a web link externally when no tracker opener is supplied", async () => {
    const app = await openLinks({}, { externalFallback: "true" });
    await app.press(`id:${unit}-no-directory-outside`);
    expect(app.openedUrls()).toEqual([url]);
  });

  const labels = new Map([[issue, "#118826"], [tracker, "ENG-1"], [disabled, "#42"]]);
  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openLinks();
      for (const step of interaction.steps) {
        if ("press" in step && step.press) {
          if (step.press === disabled) {
            await expect(app.press(`id:${step.press}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          } else {
            await app.press(`id:${step.press}`);
          }
        }
        if ("hover" in step && step.hover) {
          await app.hover(`id:${step.hover}`);
          expect(app.spanStyle(`id:${step.hover}-label >> text:${labels.get(step.hover)}`).underline).toBe(step.hover !== disabled);
          if (step.hover === issue) expect(app.spanStyle(`id:${issue}-title >> text:Measured allocations randomly zero`).underline).toBe(false);
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
      }
      if (interaction.id === `${unit}-disabled-hover`) expect(app.spanStyle(`id:${issue}-label >> text:${labels.get(issue)}`).underline).toBe(false);
      checkCalls(app, Number(interaction.id === `${unit}-press` || interaction.id === `${unit}-keyboard-enter`),
        Number(interaction.id === `${unit}-keyboard-space`));
    });
  }
});
