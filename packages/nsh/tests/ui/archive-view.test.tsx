import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { archiveSearchExample, archiveViewSessions, archiveViewStates } from "../../src/ui/archive-view.states";
import reactDark from "../../units/archive-view/react.dark.layout.json";
import reactLight from "../../units/archive-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const PAGE = "archive-view-page";
const MOBILE = "archive-view-mobile";

describe("ArchiveView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("archive-view", { colorScheme: scheme });
      const ids = archiveViewStates.flatMap(({ id }) => [
        id, `${id}-toolbar`, `${id}-count`, `${id}-results`, `${id}-bucket-__all__`, `${id}-bucket-/workspace`,
        ...archiveViewSessions.map((session) => `${id}-row-${session.id}`),
      ]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        if (expected.bounds.width === 0) {
          // React keeps the narrow page's list of projects in the document but hides it.
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("archive-view");
    expectReactTexts(app, reactLight.nodes);
  });

  test("lists the archived sessions newest first with their count", async () => {
    const app = await openUnit("archive-view");
    const ys = archiveViewSessions.map((session) => app.layout(`id:${PAGE}-row-${session.id}`)?.y ?? 0);
    expect(ys[0] < ys[1] && ys[1] < ys[2]).toBe(true);
    expect(app.texts()).toContain("3 archived sessions");
    expect(app.accessibility(`id:${PAGE}-row-ses_archive_1`)?.role).toBe("button");
    expect(app.accessibility(`id:${PAGE}-row-ses_archive_1`)?.name).toBe("Release notes for the spring update");
  });

  test("a wide page lists the projects beside the sessions; a narrow one hides them", async () => {
    const app = await openUnit("archive-view");
    expect(app.count(`id:${PAGE}-buckets`)).toBe(1);
    expect(app.count("id:archive-view-page-narrow-buckets")).toBe(0);
    expect(app.accessibility(`id:${PAGE}-bucket-__all__`)?.selected).toBe(true);
    await app.press(`id:${PAGE}-bucket-/workspace`);
    await app.waitUntil(() => app.accessibility(`id:${PAGE}-bucket-/workspace`)?.selected === true, { timeout: 1000 });
  });

  test("deleting a session asks once for that session; deleting a project asks for all of its sessions", async () => {
    const app = await openUnit("archive-view");
    await app.press(`id:${PAGE}-delete-ses_archive_2`);
    expect(probeCount(app, `delete:${PAGE}:ses_archive_2`)).toBe(1);
    await app.press(`id:${PAGE}-delete-bucket-/workspace`);
    expect(probeCount(app, `delete:${PAGE}:ses_archive_1,ses_archive_2,ses_archive_3`)).toBe(1);
  });

  test("opening a session leaves the archive once", async () => {
    const app = await openUnit("archive-view");
    await app.press(`id:${MOBILE}-open-ses_archive_1`);
    expect(probeCount(app, `leave:${MOBILE}`)).toBe(1);
  });

  test("the phone layout lists the projects as chips and offers restore on each row", async () => {
    const app = await openUnit("archive-view");
    expect(app.accessibility(`id:${MOBILE}-bucket-__all__`)?.role).toBe("button");
    expect(app.count(`id:${MOBILE}-restore-ses_archive_1`)).toBe(1);
    expect(app.accessibility(`id:${MOBILE}-restore-ses_archive_1`)?.name).toBe("Restore Release notes for the spring update");
  });

  test("loading and fetch failure stay distinct from an empty archive", async () => {
    const app = await openUnit("archive-view");
    for (const [scenario, label] of [
      ["loading", "Loading sessions…"],
      ["error", "Could not refresh sessions."],
      ["empty", "No archived sessions"],
    ]) {
      await app.press(`id:archive-view-scenario-${scenario}`);
      expect(app.count(`id:${PAGE}-empty >> text:${label}`)).toBe(1);
      expect(app.count(`id:${PAGE}-row-ses_archive_1`)).toBe(0);
    }
    await app.press("id:archive-view-scenario-ready");
    expect(app.count(`id:${PAGE}-row-ses_archive_1`)).toBe(1);
  });

  test("archive title search and exact IDs return only matching sessions, and clearing restores the list", async () => {
    const app = await openUnit("archive-view", { clock: {} });
    const search = `id:${PAGE}-search-input`;
    await app.type(search, "flaky");
    await app.clock?.runFor(250);
    expect(app.count(`id:${PAGE}-result-ses_archive_2`)).toBe(1);
    expect(app.count(`id:${PAGE}-result-ses_archive_1`)).toBe(0);
    expect(app.texts()).toContain("1 archived session");
    await app.press(`id:${PAGE}-search-clear`);
    expect(app.count(`id:${PAGE}-row-ses_archive_1`)).toBe(1);
    await app.type(search, "ses_archive_1");
    await app.clock?.runFor(250);
    await app.press(`id:${PAGE}-hit-ses_archive_1-title-action`);
    expect(probeCount(app, `link:${PAGE}:ses_archive_1:none`)).toBe(1);
    expect(probeCount(app, `leave:${PAGE}`)).toBe(1);
    await app.press(`id:${PAGE}-search-clear`);
    await app.type(search, "zzzzz");
    await app.clock?.runFor(250);
    expect(app.count(`id:${PAGE}-empty >> text:No matching archived sessions`)).toBe(1);
  });

  test("the excerpt and expanded result open their own archived message", async () => {
    const app = await openUnit("archive-view", { clock: {} });
    const { sessionId, messageId, nextMessageId, query } = archiveSearchExample;
    await app.type(`id:${PAGE}-search-input`, query);
    await app.clock?.runFor(300);
    await app.press(`id:${PAGE}-hit-${sessionId}-excerpt-action`);
    expect(probeCount(app, `link:${PAGE}:${sessionId}:${messageId}`)).toBe(1);
    await app.press(`id:${PAGE}-hit-${sessionId}-more-matches`);
    await app.press(`id:${PAGE}-match-${nextMessageId}`);
    expect(probeCount(app, `link:${PAGE}:${sessionId}:${nextMessageId}`)).toBe(1);
    expect(probeCount(app, `leave:${PAGE}`)).toBe(2);
  });
});
