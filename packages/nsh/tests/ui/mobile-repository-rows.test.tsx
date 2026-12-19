import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { mobileRepositoryListEndStates, mobileRepositoryRowStates } from "../../src/ui/mobile-repository-rows.states";
import reactDark from "../../units/mobile-repository-rows/react.dark.layout.json";
import reactLight from "../../units/mobile-repository-rows/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = [...mobileRepositoryRowStates.map((state) => state.id), ...mobileRepositoryListEndStates.map((state) => `${state.id}-frame`)];

describe("MobileRepositoryRows", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-repository-rows", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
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
    const app = await openUnit("mobile-repository-rows");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a row is a button named by the repository, selected when active, activating its directory once", async () => {
    const app = await openUnit("mobile-repository-rows");
    const row = app.accessibility("id:mobile-repository-rows-row-active");
    expect({ role: row?.role, label: row?.label, selected: row?.selected }).toEqual({ role: "button", label: "app", selected: true });
    await app.press("id:mobile-repository-rows-row-one");
    expect(probeCount(app, "mobile-repository-rows-row-one:activate:/work/api")).toBe(1);
  });

  test("a row shows the branch, the sync counts and the changed file count named in words, or no changes", async () => {
    const app = await openUnit("mobile-repository-rows");
    expect(app.texts()).toContain("feature/login");
    expect(app.texts()).toContain(t("gitView.sync.syncCounts", { behind: 1, ahead: 2 }));
    expect(app.accessibility("id:mobile-repository-rows-row-active-count")?.label).toBe(t("gitView.repositories.changedFilesPlural", { count: 2 }));
    expect(app.accessibility("id:mobile-repository-rows-row-one-count")?.label).toBe(t("gitView.repositories.changedFilesSingle", { count: 1 }));
    expect(app.shows("id:mobile-repository-rows-row-clean-no-changes")).toBe(true);
    expect(app.count("id:mobile-repository-rows-row-clean-branch")).toBe(0);
  });

  test("an unreadable repository says so and retries once", async () => {
    const app = await openUnit("mobile-repository-rows");
    expect(app.texts()).toContain(t("gitView.repositories.couldNotRead"));
    await app.press("id:mobile-repository-rows-end-collapsed-broken-retry");
    expect(probeCount(app, "mobile-repository-rows-end-collapsed:retry:/work/broken")).toBe(1);
  });

  test("clean repositories fold behind a counted toggle that opens and activates them", async () => {
    const app = await openUnit("mobile-repository-rows");
    const id = "mobile-repository-rows-end-collapsed";
    expect(app.texts()).toContain(t("gitView.repositories.moreWithoutChangesPlural", { count: 2 }));
    expect(app.accessibility(`id:${id}-clean-toggle`)?.expanded).toBe(false);
    expect(app.count(`id:${id}-tools`)).toBe(0);
    await app.press(`id:${id}-clean-toggle`);
    expect(probeCount(app, `${id}:toggle`)).toBe(1);
    expect(app.shows(`id:${id}-tools`)).toBe(true);
    await app.press(`id:${id}-infra`);
    expect(probeCount(app, `${id}:activate:/work/infra`)).toBe(1);
    expect(app.accessibility("id:mobile-repository-rows-end-expanded-infra")?.selected).toBe(true);
    expect(app.texts()).toContain(t("gitView.repositories.withoutChangesSingle", { count: 1 }));
  });

  test("an incomplete or failed search says so, and the failure retries discovery once", async () => {
    const app = await openUnit("mobile-repository-rows");
    expect(app.texts()).toContain(t("gitView.repositories.searchIncomplete"));
    expect(app.texts()).toContain(t("gitView.repositories.searchFailed"));
    await app.press("id:mobile-repository-rows-end-single-retry-discovery");
    expect(probeCount(app, "mobile-repository-rows-end-single:retry-discovery")).toBe(1);
  });

  test("one clean repository after changed ones is counted as one more, and lists its ahead count", async () => {
    const app = await openUnit("mobile-repository-rows");
    expect(app.texts()).toContain(t("gitView.repositories.moreWithoutChangesSingle", { count: 1 }));
    expect(app.accessibility("id:mobile-repository-rows-end-more-single-clean-toggle")?.expanded).toBe(true);
    expect(app.shows("id:mobile-repository-rows-end-more-single-infra-sync")).toBe(true);
  });

  test("Tab reaches the first row and Space activates it once", async () => {
    const app = await openUnit("mobile-repository-rows");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "mobile-repository-rows-row-active:activate:/work/app")).toBe(1);
  });
});
