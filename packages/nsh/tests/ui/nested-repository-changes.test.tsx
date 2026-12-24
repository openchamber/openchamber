import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { diffFailure, directory, failure, filePath, imagePath, oldImagePath } from "../../src/ui/nested-repository-changes.states";
import theme from "../../theme/themes/openchamber.theme.json";
import reactDark from "../../units/nested-repository-changes/react.dark.layout.json";
import reactLight from "../../units/nested-repository-changes/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const idFor = (name: string) => `nested-repository-changes-${name}`;
const part = (state: string, part: string) => `id:${idFor(state)}-${part}`;
const open = (state: string) => openUnit("nested-repository-changes", {}, { state: idFor(state) });

describe("NestedRepositoryChanges", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the list matches React's layout and text in ${scheme}`, async () => {
      const app = await openUnit("nested-repository-changes", { colorScheme: scheme });
      await app.waitFor(part("base", `file-${filePath}`));
      for (const id of [idFor("base"), `${idFor("base")}-file-${filePath}`]) {
        const node = react.nodes.find((item: { testID: string | null }) => item.testID === id);
        expect(node).toBeDefined();
        if (!node) continue;
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
      }
      for (const node of react.nodes) if (node.text) expectReactText(app.texts(), node.text);
    });
  }

  test("status requests are fresh, and a failed list can be retried", async () => {
    const app = await open("error");
    await app.waitFor(part("error", "retry"));
    expect(app.texts()).toContain(failure);
    expect(probeCount(app, `status:${directory}:true`)).toBe(1);
    await app.press(part("error", "retry"));
    await app.waitFor(part("error", `file-${filePath}`));
    expect(probeCount(app, `status:${directory}:true`)).toBe(2);
    expect(app.texts()).not.toContain(failure);
  });

  test("an expanded text file sends the working path and context lines; a rename sends the previous path and staged flag", async () => {
    const app = await open("base");
    const row = part("base", `file-${filePath}`);
    await app.waitFor(row);
    expect(app.accessibility(row)?.expanded).toBe(false);
    await app.press(row);
    expect(app.accessibility(row)?.expanded).toBe(true);
    expect(probeCount(app, `patch:${directory}:${filePath}:false:3`)).toBe(1);
    await app.press(row);
    expect(app.accessibility(row)?.expanded).toBe(false);
    const versionRow = part("base", `file-${imagePath}`);
    await app.press(versionRow);
    expect(probeCount(app, `versions:${directory}:${imagePath}:true:${oldImagePath}`)).toBe(1);
  });

  test("an expanded text file draws the lines of its patch", async () => {
    const app = await open("text-diff");
    await app.waitUntil(() => app.texts().includes("after"));
    expect(app.texts()).toContain("before");
  });

  test("repository loading and file loading are distinct from a clean repository", async () => {
    expect((await open("loading")).texts()).toContain(t("diffView.nestedRepository.loading"));
    expect((await open("empty")).texts()).toContain(t("diffView.nestedRepository.noChanges"));
    expect((await open("loading-diff")).texts()).toContain(t("diffView.state.loadingDiff"));
    expect((await open("diff-error")).texts()).toContain(diffFailure);
  });

  test("large diffs disclose explicitly, and a find reveal opens them already rendered", async () => {
    const app = await open("large");
    const control = part("large", `file-${filePath}-render-anyway`);
    await app.waitFor(control);
    expect(app.accessibility(control)?.name).toBe(t("diffView.actions.renderAnyway"));
    await app.press(control);
    expect(app.count(control)).toBe(0);
    const revealed = await open("revealed-large");
    expect(revealed.accessibility(part("revealed-large", `file-${filePath}`))?.expanded).toBe(true);
    expect(revealed.count(part("revealed-large", `file-${filePath}-render-anyway`))).toBe(0);
  });

  test("opening a project passes the nested directory and the returned project identity", async () => {
    const app = await open("base");
    const button = part("base", "open-project");
    expect(app.accessibility(button)?.name).toBe(t("diffView.nestedRepository.openAsProject"));
    await app.press(button);
    expect(probeCount(app, `project:${directory}`)).toBe(1);
    expect(probeCount(app, `draft:nested-project:${directory}`)).toBe(1);
    const failed = await open("failed-project");
    await failed.press(part("failed-project", "open-project"));
    expect(probeCount(failed, `draft:nested-project:${directory}`)).toBe(0);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`change letters carry the colour of their state in ${scheme}`, async () => {
      const app = await openUnit("nested-repository-changes", { colorScheme: scheme }, { state: idFor("base") });
      const row = (path: string) => part("base", `file-${path}`);
      await app.waitFor(row(filePath));
      expect(app.spanStyle(`${row(filePath)} >> text:M`).color).toBe(theme.cssVars[scheme]["status-warning"]);
      expect(app.spanStyle(`${row(imagePath)} >> text:R`).color).toBe(theme.cssVars[scheme]["muted-foreground"]);
    });
  }
});
