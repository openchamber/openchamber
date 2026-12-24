import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { useMobileWorkingChangesStates } from "../../src/ui/use-mobile-working-changes.states";
import reactDark from "../../units/use-mobile-working-changes/react.dark.layout.json";
import reactLight from "../../units/use-mobile-working-changes/react.light.layout.json";
import { heightAroundTexts } from "../helpers/wrapped-text";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "use-mobile-working-changes";
const ROOT = "/workspace/monorepo";
const summary = (app: Awaited<ReturnType<typeof openUnit>>, id: string) => app.accessibility(`id:${id}-summary`)?.label;

describe("useMobileWorkingChanges", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn with React's height, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const compared = useMobileWorkingChangesStates.map(({ id }) => {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const summaryOfReact = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-summary`);
        expect([expected, summaryOfReact]).not.toContain(undefined);
        // The test host wraps the summary into other lines than React, so the lists are compared around it.
        const around = (height: number | undefined, text: number | undefined) => heightAroundTexts(height, [{ height: text, line: 17 }]);
        return {
          id,
          height: around(app.layout(`id:${id}`)?.height, app.layout(`id:${id}-summary`)?.height),
          expected: around(expected?.bounds.height, summaryOfReact?.bounds.height),
        };
      });
      expect(compared.length).toBe(useMobileWorkingChangesStates.length);
      for (const entry of compared) expectReactBox({ id: entry.id, height: entry.height }, { id: entry.id, height: entry.expected });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    expectReactTexts(app, reactLight.nodes);
  });

  test("one repository shows no row and no name; one inside a folder is named; several are listed and named in results", async () => {
    const app = await openUnit(UNIT);
    expect(summary(app, `${UNIT}-single`)).toBe("single · - · - · idle · Done");
    expect(app.count(`id:${UNIT}-single-repositories-end`)).toBe(0);
    expect(summary(app, `${UNIT}-nested`)).toBe("single · packages/tool · - · idle · Done");
    expect(summary(app, `${UNIT}-several`)).toBe("lists · app · app · idle · Done (in api)");
    expect(app.count(`id:${UNIT}-several-repository-app`)).toBe(1);
    expect(app.count(`id:${UNIT}-several-repository-api`)).toBe(1);
  });

  test("a folder whose repositories are never picked lists them with nothing active", async () => {
    const app = await openUnit(UNIT);
    expect(summary(app, `${UNIT}-picks-by-hand`)).toBe("lists · - · none · idle · Done");
  });

  test("a failed search for repositories is listed and Retry searches again", async () => {
    const app = await openUnit(UNIT);
    expect(summary(app, `${UNIT}-discovery-failed`)?.startsWith("lists")).toBe(true);
    expect(app.count(`id:${UNIT}-discovery-failed-end-search-failed`)).toBe(1);
    await app.press(`id:${UNIT}-discovery-failed-end-retry-discovery`);
    expect(probeCount(app, `${UNIT}-discovery-failed:retryDiscovery`)).toBe(1);
  });

  test("the clean repositories open and close from the hook's state", async () => {
    const app = await openUnit(UNIT);
    const toggle = `id:${UNIT}-clean-and-unread-end-clean-toggle`;
    expect(app.accessibility(toggle)?.role).toBe("button");
    expect(app.accessibility(toggle)?.expanded).toBe(false);
    await app.press(toggle);
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    expect(app.count(`id:${UNIT}-clean-and-unread-end-docs`)).toBe(1);
    await app.press(toggle);
    expect(app.accessibility(toggle)?.expanded).toBe(false);
  });

  test("staging a file of another repository stages it there, makes that repository active and refreshes it", async () => {
    const app = await openUnit(UNIT);
    const id = `${UNIT}-several`;
    await app.press(`id:${id}-file-2-0-action`);
    await app.waitUntil(() => probeCount(app, `${id}:refresh:${ROOT}/api`) === 1);
    expect(probeCount(app, `${id}:stage:${ROOT}/api:server.ts`)).toBe(1);
    expect(probeCount(app, `${id}:onActivate:${ROOT}/api`)).toBe(1);
  });

  test("unstaging in the active repository does not activate it again", async () => {
    const app = await openUnit(UNIT);
    const id = `${UNIT}-several`;
    await app.press(`id:${id}-file-0-0-action`);
    await app.waitUntil(() => probeCount(app, `${id}:refresh:${ROOT}/app`) === 1);
    expect(probeCount(app, `${id}:unstage:${ROOT}/app:src/main.ts`)).toBe(1);
    expect(probeCount(app, `${id}:onActivate:${ROOT}/app`)).toBe(0);
  });

  test("a failed stage says why, named with its repository", async () => {
    const app = await openUnit(UNIT, {}, { gitFails: "true" });
    const id = `${UNIT}-several`;
    await app.press(`id:${id}-file-2-0-action`);
    await app.waitUntil(() => app.texts().includes("index.lock exists (in api)"));
  });

  test("discarding a file of another repository leaves the active one and reports the revert there", async () => {
    const app = await openUnit(UNIT);
    const id = `${UNIT}-several`;
    await app.press(`id:${id}-file-2-0-revert`);
    await app.waitUntil(() => probeCount(app, `${id}:refresh:${ROOT}/api`) === 1);
    expect(probeCount(app, `${id}:revert:${ROOT}/api:server.ts`)).toBe(1);
    expect(probeCount(app, `${id}:onActivate:${ROOT}/api`)).toBe(0);
    await app.waitUntil(() => app.texts().some((text) => text.includes("server.ts") && text.endsWith("(in api)")));
  });

  test("opening a diff activates its repository and passes the path and section", async () => {
    const app = await openUnit(UNIT);
    const id = `${UNIT}-several`;
    await app.press(`id:${id}-file-2-0-view`);
    expect(probeCount(app, `${id}:onActivate:${ROOT}/api`)).toBe(1);
    expect(probeCount(app, `${id}:onOpenDiff:${ROOT}/api:server.ts:false`)).toBe(1);
  });

  test("Revert all reverts only the active repository's files and reports the count", async () => {
    const app = await openUnit(UNIT);
    const id = `${UNIT}-single`;
    await app.press(`id:${id}-revert-all`);
    await app.waitUntil(() => probeCount(app, `${id}:refresh:${ROOT}`) === 1);
    expect(probeCount(app, `${id}:revert:${ROOT}:README.md`)).toBe(1);
    expect(probeCount(app, `${id}:revert:${ROOT}:notes/todo.md`)).toBe(1);
    expect(probeCount(app, `${id}:revert:${ROOT}:src/main.ts`)).toBe(0);
    await app.waitUntil(() => summary(app, id)?.includes("idle") === true);
    expect(app.texts()).toContain("Reverted 2 files");
  });

  test("Revert all with a failed file warns with both counts", async () => {
    const app = await openUnit(UNIT, {}, { partialFails: "true" });
    const id = `${UNIT}-single`;
    await app.press(`id:${id}-revert-all`);
    await app.waitUntil(() => probeCount(app, `${id}:refresh:${ROOT}`) === 1);
    await app.waitUntil(() => app.texts().includes("Reverted 1 file, 1 failed"));
  });
});
