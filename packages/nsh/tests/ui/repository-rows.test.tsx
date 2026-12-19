import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { repositoryRowsStates } from "../../src/ui/repository-rows.states";
import reactDark from "../../units/repository-rows/react.dark.layout.json";
import reactLight from "../../units/repository-rows/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ROW_PARTS = ["", "-toggle", "-pick", "-stage-all", "-count"];
const ids = repositoryRowsStates.flatMap((state) => {
  if (state.kind === "row") return [`${state.id}-frame`, ...ROW_PARTS.map((part) => `${state.id}${part}`)];
  return [
    `${state.id}-frame`, state.id, `${state.id}-clean`, `${state.id}-clean-toggle`, `${state.id}-incomplete`, `${state.id}-failed`, `${state.id}-retry-discovery`,
    ...(state.shown ?? []).flatMap((_repository, index) => ROW_PARTS.map((part) => `${state.id}-row-${index}${part}`)),
    ...(state.unread ?? []).flatMap((_repository, index) => [`${state.id}-unread-${index}`, `${state.id}-unread-${index}-retry`]),
  ];
});

describe("RepositoryRows", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("repository-rows", { colorScheme: scheme });
      let compared = 0;
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("repository-rows");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a repository row toggles its files and activates its repository, once each", async () => {
    const app = await openUnit("repository-rows");
    const toggle = app.accessibility("id:repo-row-toggle");
    expect({ role: toggle?.role, label: toggle?.name, expanded: toggle?.expanded ?? false }).toEqual({
      role: "button", label: t("gitView.repositories.showFilesAria", { name: "app" }), expanded: false,
    });
    expect(app.accessibility("id:repo-row-expanded-toggle")?.name).toBe(t("gitView.repositories.hideFilesAria", { name: "app" }));
    await app.press("id:repo-row-toggle");
    await app.press("id:repo-row-pick");
    expect(probeCount(app, "repo-row-toggle")).toBe(1);
    expect(probeCount(app, "repo-row-activate")).toBe(1);
  });

  test("a row counts changed files, says no changes for a clean one, and shows ahead and behind", async () => {
    const app = await openUnit("repository-rows");
    expect(app.accessibility("id:repo-row-count")?.name).toBe(t("gitView.repositories.changedFilesPlural", { count: 3 }));
    expect(app.count("id:repo-row-clean-toggle")).toBe(0);
    expect(app.texts()).toContain(t("gitView.repositories.noChanges"));
    expect(app.texts()).toContain(t("gitView.sync.syncCounts", { behind: 1, ahead: 2 }));
  });

  test("stage all is labelled with the repository and runs once", async () => {
    const app = await openUnit("repository-rows");
    expect(app.accessibility("id:repo-row-expanded-stage-all")?.name).toBe(t("gitView.repositories.stageAllIn", { name: "app" }));
    await app.press("id:repo-row-rtl-stage-all");
    expect(probeCount(app, "repo-row-rtl-stage-all")).toBe(1);
    expect(app.count("id:repo-row-stage-all")).toBe(0);
  });

  test("the list ends with unreadable rows, the folded clean repositories and the search notes", async () => {
    const app = await openUnit("repository-rows");
    expect(app.texts()).toContain(t("gitView.repositories.couldNotRead"));
    expect(app.texts()).toContain(t("gitView.repositories.moreWithoutChangesPlural", { count: 2 }));
    expect(app.texts()).toContain(t("gitView.repositories.searchIncomplete"));
    expect(app.texts()).toContain(t("gitView.repositories.withoutChangesSingle", { count: 1 }));
    await app.press("id:repo-list-unread-0-retry");
    expect(probeCount(app, "repo-list-retry")).toBe(1);
    expect(app.count("id:repo-list-clean-row-0")).toBe(0);
    await app.press("id:repo-list-clean-toggle");
    await app.press("id:repo-list-clean-row-1");
    expect(probeCount(app, "repo-list-activate")).toBe(1);
    await app.press("id:repo-list-failed-retry-discovery");
    expect(probeCount(app, "repo-list-failed-retry-discovery")).toBe(1);
  });

  test("the shown count replaces the file count, in the singular for one", async () => {
    const app = await openUnit("repository-rows");
    expect(app.accessibility("id:repo-row-shown-count-count")?.name).toBe(t("gitView.repositories.changedFilesSingle", { count: 1 }));
    expect(app.count("id:repo-row-shown-count-toggle")).toBe(1);
  });

  test("a repository without a branch or changes shows only its name and no changes", async () => {
    const app = await openUnit("repository-rows");
    expect(app.count("id:repo-row-no-branch-toggle")).toBe(0);
    expect(app.count("id:repo-row-no-branch-count")).toBe(0);
    expect(app.count("id:repo-row-no-branch >> text:tools")).toBe(1);
  });

  test("the clean fold names its count in the four wordings", async () => {
    const app = await openUnit("repository-rows");
    const texts = app.texts();
    expect(texts).toContain(t("gitView.repositories.withoutChangesPlural", { count: 2 }));
    expect(texts).toContain(t("gitView.repositories.moreWithoutChangesSingle", { count: 1 }));
    expect(texts).toContain(t("gitView.repositories.moreWithoutChangesPlural", { count: 2 }));
    expect(texts).toContain(t("gitView.repositories.withoutChangesSingle", { count: 1 }));
  });

  test("an empty listing draws no rows, fold or notes", async () => {
    const app = await openUnit("repository-rows");
    for (const part of ["-row-0", "-clean", "-clean-toggle", "-incomplete", "-failed", "-unread-0"]) {
      expect({ part, shown: app.count(`id:repo-list-empty${part}`) }).toEqual({ part, shown: 0 });
    }
  });

  test("the clean fold opens and closes, says so, and a clean row activates with its directory", async () => {
    const app = await openUnit("repository-rows");
    expect(app.accessibility("id:repo-list-only-clean-clean-toggle")?.expanded).toBe(false);
    await app.press("id:repo-list-only-clean-clean-toggle");
    expect(app.accessibility("id:repo-list-only-clean-clean-toggle")?.expanded).toBe(true);
    expect(app.texts()).toContain(t("gitView.sync.syncCounts", { behind: 3, ahead: 0 }));
    await app.press("id:repo-list-only-clean-clean-row-1");
    expect(probeCount(app, "repo-list-only-clean-activate")).toBe(1);
    await app.press("id:repo-list-only-clean-clean-toggle");
    expect(app.count("id:repo-list-only-clean-clean-row-0")).toBe(0);
  });

  test("Return and Space on the focused fold toggle it", async () => {
    const app = await openUnit("repository-rows");
    await app.press("id:repo-end-clean-toggle");
    expect(app.count("id:repo-end-clean-row-0")).toBe(1);
    await app.keyboard.press("return");
    expect(app.count("id:repo-end-clean-row-0")).toBe(0);
    await app.keyboard.press("space");
    expect(app.count("id:repo-end-clean-row-0")).toBe(1);
  });

  test("the list end alone draws the unreadable row, the fold and the incomplete note", async () => {
    const app = await openUnit("repository-rows");
    expect(app.count("id:repo-end-unread-0")).toBe(1);
    expect(app.count("id:repo-end-clean-toggle")).toBe(1);
    expect(app.count("id:repo-end-incomplete")).toBe(1);
    await app.press("id:repo-end-unread-0-retry");
    expect(probeCount(app, "repo-end-retry")).toBe(1);
  });
});
