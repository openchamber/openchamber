import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { overviewSessions, overviewViewStates } from "../../src/ui/overview-view.states";
import reactDark from "../../units/overview-view/react.dark.layout.json";
import reactLight from "../../units/overview-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const PAGE = "overview-view-page";

describe("OverviewView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("overview-view", { colorScheme: scheme });
      const ids = overviewViewStates.flatMap(({ id }) => [
        id, `${id}-waiting`, `${id}-done`,
        ...Object.values(overviewSessions).map((session) => `${id}-row-${session.id}`),
      ]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("overview-view");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("sums up, lists what waits first and names the question asked", async () => {
    const app = await openUnit("overview-view");
    const texts = app.texts();
    expect(texts).toContain("3 need you");
    expect(texts).toContain("2 look done");
    expect(texts).toContain("Which branch?");
    expect(texts).toContain("From Alex");
    expect(texts).not.toContain("Not in work");
    const asking = app.layout(`id:${PAGE}-row-asking`)?.y ?? 0;
    const finished = app.layout(`id:${PAGE}-row-finished`)?.y ?? 0;
    expect(asking < finished).toBe(true);
  });

  test("Done marks one session once; Mark all done asks first, then marks both", async () => {
    const app = await openUnit("overview-view");
    await app.press(`id:${PAGE}-done-done-a`);
    await app.waitUntil(() => probeCount(app, `done:${PAGE}:done-a`) === 1, { timeout: 1000 });
    await app.press(`id:${PAGE}-done-all`);
    expect(probeCount(app, `done:${PAGE}:done-a,done-b`)).toBe(0);
    await app.waitFor(`id:${PAGE}-bulk`);
    const texts = app.texts();
    expect(texts).toContain("Mark 2 sessions done?");
    expect(texts).toContain("Release notes");
    expect(texts).toContain("Tray icon states");
    await app.press(`id:${PAGE}-bulk-confirm`);
    await app.waitUntil(() => probeCount(app, `done:${PAGE}:done-a,done-b`) === 1, { timeout: 1000 });
  });

  test("cancelling Mark all done marks nothing", async () => {
    const app = await openUnit("overview-view");
    await app.press(`id:${PAGE}-done-all`);
    await app.waitFor(`id:${PAGE}-bulk`);
    await app.press(`id:${PAGE}-bulk-cancel`);
    await app.waitUntil(() => !app.shows(`id:${PAGE}-bulk`), { timeout: 1000 });
    expect(probeCount(app, `done:${PAGE}:done-a,done-b`)).toBe(0);
  });

  test("only the question gets an Answer button, and the question is named", async () => {
    const app = await openUnit("overview-view");
    expect(app.accessibility(`id:${PAGE}-open-asking`)?.name).toBe("Answer");
    expect(app.accessibility(`id:${PAGE}-open-finished`)?.name).toBe("Open");
    expect(app.texts()).toContain("asks a question");
  });

  test("the counts are buttons that name what they count", async () => {
    const app = await openUnit("overview-view");
    const node = app.accessibility(`id:${PAGE}-count-waiting`);
    expect({ role: node?.role, name: node?.label ?? node?.name }).toEqual({ role: "button", name: "3 need you" });
    await app.press(`id:${PAGE}-count-done`);
    expect(app.shows(`id:${PAGE}-done`)).toBe(true);
  });

  test("while sessions load the page says so", async () => {
    const app = await openUnit("overview-view", {}, { variant: "loading" });
    expect(app.texts()).toContain(t("sessions.sidebar.group.empty.loadingSessions"));
    expect(app.count(`id:${PAGE}-counts`)).toBe(0);
  });

  test("while sessions load, a waiting page is listed above the loading line", async () => {
    const app = await openUnit("overview-view", {}, { variant: "loading-pages" });
    const texts = app.texts();
    expect(texts).toContain("Migration plan");
    expect(texts).toContain(t("sessions.sidebar.group.empty.loadingSessions"));
  });

  test("with nothing to do the page is calm", async () => {
    const app = await openUnit("overview-view", {}, { variant: "calm" });
    expect(app.texts()).toContain(t("overview.count.calm"));
    expect(app.count(`id:${PAGE}-waiting`)).toBe(0);
  });

  test("opening a row leaves the overview once", async () => {
    const app = await openUnit("overview-view");
    await app.press(`id:${PAGE}-row-done-b-open`);
    expect(probeCount(app, `leave:${PAGE}`)).toBe(1);
  });

  test("a received page that waits opens itself", async () => {
    const app = await openUnit("overview-view");
    await app.press(`id:${PAGE}-page-ra_plan-open`);
    expect(probeCount(app, `page:${PAGE}:ra_plan`)).toBe(1);
  });
});
