import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { literal } from "../helpers/selector";

import { trackerSettingsCopy } from "@/components/sections/integrations/trackerSettingsCopy";

import { t, template } from "../../src/lib/i18n";
import { trackerProjectMappingStates } from "../../src/ui/tracker-project-mapping.states";
import reactDark from "../../units/tracker-project-mapping/react.dark.layout.json";
import reactLight from "../../units/tracker-project-mapping/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...trackerProjectMappingStates];
const MAPPED = "tracker-project-mapping-mapped";
const linear = trackerSettingsCopy("linear").mapping;
const github = trackerSettingsCopy("github").mapping;

describe("TrackerProjectMapping", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("tracker-project-mapping", { colorScheme: scheme });
      await app.waitUntil(() => app.shows(`id:${MAPPED}`));
      for (const { id } of states) {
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
    const app = await openUnit("tracker-project-mapping");
    await app.waitUntil(() => app.shows(`id:${MAPPED}`));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("loads the mapping once per tracker; a failed load says so, a disconnected tracker shows nothing", async () => {
    const app = await openUnit("tracker-project-mapping");
    await app.waitUntil(() => app.shows("id:tracker-project-mapping-load-failed-load-failed"));
    expect(probeCount(app, `${MAPPED}:get:linear`)).toBe(1);
    expect(app.texts()).toContain(t(linear.loadFailed, { provider: "Linear" }));
    expect(app.count("id:tracker-project-mapping-disconnected")).toBe(0);
  });

  test("the default project select shows the project's label, its path without one, and None without a project", async () => {
    const app = await openUnit("tracker-project-mapping");
    await app.waitUntil(() => app.shows(`id:${MAPPED}`));
    expect(app.shows(`id:${MAPPED}-default >> text:OpenChamber`)).toBe(true);
    expect(app.shows(`id:tracker-project-mapping-unknown-default-default >> text:${literal("/Users/dev/old/checkout")}`)).toBe(true);
    const none = template(linear.defaultProjectNone);
    expect(app.shows(`id:tracker-project-mapping-no-default-default >> text:${none}`)).toBe(true);
  });

  test("only project containers get a row, named key · name, with Use default when unmapped", async () => {
    const app = await openUnit("tracker-project-mapping");
    await app.waitUntil(() => app.shows(`id:${MAPPED}`));
    expect(app.texts()).toContain("OC · OpenChamber");
    expect(app.texts()).toContain("Website");
    expect(app.count(`id:${MAPPED}-container-c4`)).toBe(0);
    expect(app.shows(`id:${MAPPED}-container-c2 >> text:${template(linear.containerUseDefault)}`)).toBe(true);
    expect(app.shows(`id:${MAPPED}-container-c3 >> text:${literal("/Users/dev/projects/archived-ops")}`)).toBe(true);
    expect(app.accessibility(`id:${MAPPED}-container-c1`)?.label).toBe(
      t(linear.containerAria, { team: "OC", provider: "Linear" }),
    );
  });

  test("a tracker without containers says so", async () => {
    const app = await openUnit("tracker-project-mapping");
    await app.waitUntil(() => app.shows("id:tracker-project-mapping-unknown-default-empty-containers"));
    expect(app.texts()).toContain(t(github.emptyContainers, { provider: "GitHub" }));
  });

  test("choosing a default project saves the whole mapping once and reports saving then saved", async () => {
    const app = await openUnit("tracker-project-mapping");
    await app.waitUntil(() => app.shows(`id:${MAPPED}`));
    await app.press(`id:${MAPPED}-default`);
    await app.press("role:option[Marketing site redesign with the new pricing pages]");
    await app.waitUntil(() => probeCount(app, `${MAPPED}:save-state:saved`) === 1);
    expect(probeCount(app, `${MAPPED}:set:/Users/dev/projects/a-very-long-project-folder-name-for-the-marketing-site-redesign:c1=/Users/dev/projects/openchamber,c3=/Users/dev/projects/archived-ops`)).toBe(1);
    expect(probeCount(app, `${MAPPED}:save-state:saving`)).toBe(1);
  });

  test("mapping a container to Use default drops it from the saved paths", async () => {
    const app = await openUnit("tracker-project-mapping");
    await app.waitUntil(() => app.shows(`id:${MAPPED}`));
    await app.press(`id:${MAPPED}-container-c1`);
    await app.press(`role:option[${template(linear.containerUseDefault)}]`);
    await app.waitUntil(() => probeCount(app, `${MAPPED}:save-state:saved`) === 1);
    expect(probeCount(app, `${MAPPED}:set:/Users/dev/projects/openchamber:c3=/Users/dev/projects/archived-ops`)).toBe(1);
  });

  test("a failed save reports an error and keeps the mapping", async () => {
    const app = await openUnit("tracker-project-mapping", {}, { save: "fail" });
    await app.waitUntil(() => app.shows(`id:${MAPPED}`));
    await app.press(`id:${MAPPED}-default`);
    await app.press(`role:option[${template(linear.defaultProjectNone)}]`);
    await app.waitUntil(() => probeCount(app, `${MAPPED}:save-state:error`) === 1);
    expect(app.shows(`id:${MAPPED}-default >> text:OpenChamber`)).toBe(true);
  });

  test("without projects the selects are disabled and the empty note shows", async () => {
    const app = await openUnit("tracker-project-mapping", {}, { projects: "none" });
    await app.waitUntil(() => app.shows(`id:${MAPPED}`));
    expect(app.shows(`id:${MAPPED}-empty-projects`)).toBe(true);
    expect(app.texts()).toContain(t(linear.emptyProjects, { provider: "Linear" }));
    expect(app.accessibility(`id:${MAPPED}-default`)?.disabled).toBe(true);
  });
});
