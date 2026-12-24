import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { shellFixtureDirectory, shellFixtureFinal, shellFixtureOutput, shellToolPartContentStates, shellFixtureTracked } from "../../src/ui/shell-tool-part-content.states";
import reactDark from "../../units/shell-tool-part-content/react.dark.layout.json";
import reactLight from "../../units/shell-tool-part-content/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "shell-tool-part-content";
const target = (part: string) => `id:${unit}-${part}`;
type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

// Headless text has approximate glyph widths, so the command takes one 22 px line where a browser, in both apps, takes two.
const HEADLESS_SHORTER = new Map([["live", 22], ["interrupted", 22]]);

describe("Shell tool content", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`renders the collapsed, expanded and stopped rows at React's height in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const name of ["collapsed", "live", "interrupted"]) {
        const expected: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === `${unit}-${name}`);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(target(name))?.height }, { id: expected?.testID, height: (expected?.bounds.height ?? 0) - (headless(app) ? (HEADLESS_SHORTER.get(name) ?? 0) : 0) });
        expectReactBox({ id: `${unit}-${name}`, fill: app.viewStyle(target(name))?.backgroundColor ?? null }, {
          id: `${unit}-${name}`, fill: expected?.background,
        });
      }
      expect(reference.nodes.some((node: ReferenceRow) => node.text?.includes(shellFixtureOutput))).toBe(true);
      expect(app.texts().join(" ")).toContain(shellFixtureOutput);
    });
  }

  test("reads only once a tracked command expands, then shows the completed output", async () => {
    const app = await openUnit(unit);
    const id = `${unit}-collapsed`;
    const read = `${id}:read:sh_${id}:/repo`;
    expect(probeCount(app, read)).toBe(0);
    expect(app.accessibility(target("collapsed-header"))?.role).toBe("button");
    await app.press(target("collapsed-header"));
    expect(probeCount(app, `${id}:toggle:${id}`)).toBe(1);
    expect(probeCount(app, read)).toBe(1);
    await app.press(target("collapsed-complete"));
    expect(app.count(target("collapsed-stop"))).toBe(0);
    expect(app.texts().join(" ")).toContain(shellFixtureFinal);
  });

  test("stop forwards the owning session and shell only after the move settles", async () => {
    const app = await openUnit(unit);
    const id = `${unit}-collapsed`;
    const stop = target("collapsed-stop");
    const shell = shellToolPartContentStates.flatMap((state) => {
      const tracked = shellFixtureTracked(state);
      return state.id === id && tracked ? [tracked] : [];
    })[0];
    if (!shell) throw new Error("Missing tracked shell");
    expect(app.accessibility(stop)?.role).toBe("button");
    expect(app.accessibility(stop)?.name).toBe(t("chat.toolPart.background.stop"));
    expect(app.accessibility(stop)?.disabled).toBe(false);
    await app.press(stop);
    expect(app.count(stop)).toBe(0);
    expect(probeCount(app, `${id}:move:${shell.sessionID}:${shellFixtureDirectory}`)).toBe(1);
    const call = { sessionID: shell.sessionID, sessionDirectory: shellFixtureDirectory, shell: { shellID: shell.id, shellDirectory: shell.directory, command: shell.command } };
    const stopped = `${id}:stop:${JSON.stringify(call)}`;
    expect(probeCount(app, stopped)).toBe(0);
    await app.press(target("collapsed-settle"));
    await app.waitUntil(() => probeCount(app, stopped) === 1);
    expect(app.count(stop)).toBe(0);
    expect(app.count(target("plain-running-stop"))).toBe(0);
    expect(app.count(target("stopping-stop"))).toBe(0);
  });

  test("failed moves and stops restore the action and show the translated error", async () => {
    for (const part of ["move-fails", "stop-fails"]) {
      const app = await openUnit(unit);
      const stop = target(`${part}-stop`);
      await app.press(stop);
      if (part === "stop-fails") {
        expect(app.count(stop)).toBe(0);
        await app.press(target(`${part}-settle`));
      }
      await app.waitUntil(() => app.count(stop) === 1);
      const error = t("chat.toolPart.background.stopFailed");
      await app.waitUntil(() => app.texts().includes(error));
      expect(app.texts().filter((text) => text === error)).toHaveLength(1);
    }
  });

  test("interruption strips the model notice and falls back to the stopped notice for empty output", async () => {
    const app = await openUnit(unit);
    expect(app.count(target("interrupted-stop"))).toBe(0);
    expect(app.texts().join(" ")).toContain(t("chat.toolPart.background.stoppedLabel"));
    expect(app.texts().join(" ")).toContain(t("chat.toolPart.background.stoppedNotice"));
    expect(app.texts().join(" ")).not.toContain("Command interrupted by the user.");
  });
});
