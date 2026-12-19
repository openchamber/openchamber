import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { satelliteProjectsStates } from "../../src/ui/satellite-projects.states";
import reactDark from "../../units/satellite-projects/react.dark.layout.json";
import reactLight from "../../units/satellite-projects/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";

const LIST = "satellite-projects-every-state";
const row = (identity: string) => `${LIST}-${identity}`;

describe("SatelliteProjects", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every list, row and state badge is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("satellite-projects", { colorScheme: scheme });
      const ids = satelliteProjectsStates.flatMap((state) => [
        state.id,
        ...state.machine.satellite.flatMap((project) => [`${state.id}-${project.identity}`, `${state.id}-${project.identity}-state`]),
      ]);
      for (const id of new Set(ids)) {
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
    const app = await openUnit("satellite-projects");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each project shows its state; a ready one not fetched for an hour is stale", async () => {
    const app = await openUnit("satellite-projects");
    const texts = app.texts();
    for (const text of ["Projects kept ready", "Ready", "Not fetched for an hour", "Cloning", "Needs sign-in", "Failed", "Files not delivered", "Waiting for files", "Waiting", "Removing"]) {
      expect(texts).toContain(text);
    }
    expect(texts).toContain(".env.local, config/secrets.json");
  });

  test("a project needing sign-in names the host and machine and opens the machine's tab once", async () => {
    const app = await openUnit("satellite-projects");
    expect(app.texts()).toContain("Sign in to git.example.com on build-box");
    const openTab = `id:${row("git.example.com/team/api")}-open-tab`;
    expect(app.accessibility(openTab)).toMatchObject({ role: "button", name: "Open in a new tab", disabled: false });
    expect(app.count("id:satellite-projects-no-tab-git.example.com/team/api-open-tab")).toBe(0);
    await app.press(openTab);
    expect(probeCount(app, `${LIST}:openExternalUrl:https://build-box.example.com:4096`)).toBe(1);
  });

  test("a failed clone shows git's error; refused files show each path with its reason", async () => {
    const app = await openUnit("satellite-projects");
    const texts = app.texts();
    expect(texts).toContain("fatal: could not read Username for 'https://github.com': terminal prompts disabled");
    expect(texts).toContain(".env.local: The file is larger than 1 MB.");
    expect(texts).toContain("certs/dev.pem: Update OpenChamber on build-box to send files to it over this connection");
  });

  test("a project listed twice shows once; no projects show nothing", async () => {
    const app = await openUnit("satellite-projects");
    expect(app.count("id:satellite-projects-duplicates-github.com/example/openchamber")).toBe(1);
    expect(app.count("id:satellite-projects-empty")).toBe(0);
  });

  test("Stop keeping unbinds the project once and hands the machine its new list", async () => {
    const app = await openUnit("satellite-projects");
    const stop = app.accessibility(`id:${row("github.com/example/openchamber")}-stop`);
    expect(stop?.role).toBe("button");
    expect(stop?.name).toBe("Stop keeping github.com/example/openchamber ready");
    await app.press(`id:${row("github.com/example/openchamber")}-stop`);
    await app.waitUntil(() => probeCount(app, `${LIST}:onChange:node_build_box:github.com/example/openchamber`) === 1);
    expect(probeCount(app, `${LIST}:unbind:node_build_box:github.com/example/openchamber`)).toBe(1);
    expect(app.accessibility(`id:${row("github.com/example/openchamber")}-stop`)?.disabled).toBe(true);
    expect(app.count(`id:${row("github.com/example/openchamber")}-state >> text:Removing`)).toBe(1);
  });

  test("a project being removed cannot be stopped again", async () => {
    const app = await openUnit("satellite-projects");
    expect(app.accessibility("id:satellite-projects-offline-github.com/example/old-stop")?.disabled).toBe(true);
    expect(app.accessibility(`id:${row("github.com/example/old")}-stop`)?.disabled).toBe(true);
    await expect(app.press(`id:${row("github.com/example/old")}-stop`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${LIST}:unbind:node_build_box:github.com/example/old`)).toBe(0);
  });

  test("a failed unbind leaves the list as it was", async () => {
    const app = await openUnit("satellite-projects");
    const fixture = "satellite-projects-unbind-error";
    const rowID = `${fixture}-github.com/example/openchamber`;
    await app.press(`id:${rowID}-stop`);
    await app.waitUntil(() => probeCount(app, `${fixture}:unbind:node_error:github.com/example/openchamber`) === 1
      && app.accessibility(`id:${rowID}-stop`)?.disabled === false);
    expect(app.storage()[PROBE_KEY]?.includes(`${fixture}:onChange`) ?? false).toBe(false);
    expect(app.count(`id:${rowID}-state >> text:Ready`)).toBe(1);
  });
});
