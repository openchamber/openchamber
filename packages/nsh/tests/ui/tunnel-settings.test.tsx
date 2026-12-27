import { describe, expect, test } from "nsh/test";

import { FIXTURE_LINK, tunnelFixtureId, tunnelSettingsStates } from "../../src/ui/tunnel-settings.states";
import reactDark from "../../units/tunnel-settings/react.dark.layout.json";
import reactLight from "../../units/tunnel-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { expectReactBox } from "../helpers/react-box";

const openState = (state: string) => openUnit("tunnel-settings", {}, { state });
const control = (state: string, suffix: string) => `id:${tunnelFixtureId(state)}-${suffix}`;
/** NSH's spacing still differs from React's in these states. */
const SPACED_UNLIKE_REACT = new Set(["quick-replace", "remote-empty", "remote-one", "remote-many", "local-default", "local-custom", "local-invalid", "serve", "funnel"].map(tunnelFixtureId));
const SAVED = "staging-box";
const LOAD_ERROR = "Failed to check tunnel availability";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the React and native frames match in ${scheme}`, async () => {
    const app = await openUnit("tunnel-settings", { colorScheme: scheme });
    const ids = tunnelSettingsStates.map((state) => tunnelFixtureId(state.name));
    for (const id of ids) expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
    await app.waitFor("text:Tunnel ready");
    // The browser's monospace address lines are a fraction shorter than their line height.
    const active = tunnelFixtureId("quick-active");
    const node = reference.nodes.find((candidate: { testID: string | null }) => candidate.testID === active);
    expectReactBox({ id: active, height: app.layout(`id:${active}`)?.height, fill: app.viewStyle(`id:${active}`)?.backgroundColor ?? null }, {
      id: active, height: node?.bounds.height, fill: node?.background,
    }, 2.5);
    expectHeightsAndFills(app, reference, ids.filter((id) => id !== active && !SPACED_UNLIKE_REACT.has(id)));
  });
}

describe("TunnelSettings recovery", () => {
  for (const state of ["network-recovery", "http-recovery"]) {
    test(`${state} writes only the type and reloads the saved tunnel`, async () => {
      const app = await openState(state);
      await app.waitFor(`text:${LOAD_ERROR}`);
      await app.press("text:Managed remote");
      await app.waitFor(`text:${SAVED}`);
      expect(probeCount(app, `${tunnelFixtureId(state)}:mode:managed-remote`)).toBe(1);
      expect(probeCount(app, `${tunnelFixtureId(state)}:presets-written`)).toBe(0);
      expect(app.accessibility("label:Managed remote")?.pressed).toBe("true");
      expect(app.accessibility("label:Quick")?.pressed).toBe("false");
    });
  }

  test("when saving the picked type fails, recovery keeps the server type selected", async () => {
    const app = await openState("write-failed");
    await app.waitFor(`text:${LOAD_ERROR}`);
    await app.press("text:Managed remote");
    await app.waitUntil(() => app.enabled(control("write-failed", "start")));
    expect(probeCount(app, `${tunnelFixtureId("write-failed")}:mode:managed-remote`)).toBe(1);
    expect(app.accessibility("label:Quick")?.pressed).toBe("true");
    expect(app.accessibility("label:Managed remote")?.pressed).toBe("false");
  });

  test("Start stays disabled until the recovery read settles", async () => {
    const state = "recovery-gated";
    const app = await openState(state);
    await app.waitFor(`text:${LOAD_ERROR}`);
    await app.press("text:Quick");
    expect(probeCount(app, `${tunnelFixtureId(state)}:mode:quick`)).toBe(1);
    expect(app.enabled(control(state, "start"))).toBe(false);
    await app.press(control(state, "recover"));
    await app.waitUntil(() => app.enabled(control(state, "start")));
  });

  test("changing a loaded type does not write the saved tunnel list", async () => {
    const state = "remote-one";
    const app = await openState(state);
    await app.waitFor(`text:${SAVED}`);
    await app.press("text:Managed local");
    await app.waitFor(control(state, "config-path"));
    expect(probeCount(app, `${tunnelFixtureId(state)}:mode:managed-local`)).toBe(1);
    expect(probeCount(app, `${tunnelFixtureId(state)}:presets-written`)).toBe(0);
  });

  test("a failed read cannot expose the preset editor as an empty list", async () => {
    const app = await openState("unread");
    await app.waitFor(`text:${LOAD_ERROR}`);
    await app.press("text:Managed remote");
    await app.waitFor(`text:${LOAD_ERROR}`);
    expect(app.count("text:No managed remote tunnels saved yet")).toBe(0);
    expect(app.count(control("unread", "create"))).toBe(0);
  });
});

test("checking, enterprise and invalid configuration have distinct controls", async () => {
  const loading = await openState("checking");
  expect(loading.accessibility("label:Loading")?.label).toBe("Loading");
  const enterprise = await openState("enterprise");
  await enterprise.waitUntil(() => enterprise.texts().some((value) => value.includes("aren't available in enterprise mode")));
  expect(enterprise.count(control("enterprise", "start"))).toBe(0);
  const invalid = await openState("local-invalid");
  await invalid.waitFor(control("local-invalid", "start"));
  expect(invalid.value(control("local-invalid", "config-path"))).toBe("/work/tunnel.txt");
  expect(invalid.enabled(control("local-invalid", "start"))).toBe(false);
});

test("a tunnel can start, copy its connect link and stop", async () => {
  const app = await openState("quick");
  const start = control("quick", "start");
  await app.waitFor(start);
  expect(app.accessibility(start)).toMatchObject({ role: "button", name: "Start tunnel" });
  await app.press(start);
  await app.waitFor("text:Tunnel ready");
  await app.waitFor(control("quick", "qr"));
  await app.press(control("quick", "copy"));
  expect(app.clipboard()).toBe(FIXTURE_LINK);
  await app.press(control("quick", "stop"));
  await app.waitFor(start);
  expect(app.count(control("quick", "qr"))).toBe(0);
});

test("opening a preset reveals its saved token field without displaying the stored token", async () => {
  const app = await openState("remote-many");
  const preset = control("remote-many", "preset-preset-1");
  await app.waitFor(preset);
  expect(app.accessibility(preset)?.expanded).toBe(false);
  await app.press(preset);
  expect(app.accessibility(preset)?.expanded).toBe(true);
  expect(app.value(control("remote-many", "token-preset-1"))).toBe("");
});

test("Browse uses the selected path, and Clear restores the default", async () => {
  const app = await openState("local-custom");
  const field = control("local-custom", "config-path");
  await app.waitFor(field);
  expect(app.accessibility(control("local-custom", "browse"))?.label).toBe("Browse config file");
  await app.press(control("local-custom", "browse"));
  expect(app.value(field)).toBe("/work/picked.yaml");
  await app.press(control("local-custom", "clear"));
  expect(app.value(field)).toBe("");
});

test("Enter keeps the cursor in the configuration path", async () => {
  const app = await openState("local-custom");
  const field = control("local-custom", "config-path");
  await app.waitFor(field);
  const path = app.value(field) ?? "";
  await app.type(field, "");
  await app.keyboard.press("enter");
  await app.keyboard.press("z");
  expect(app.value(field)).toBe(`${path}z`);
});

test("a new managed tunnel's name keeps the cursor while it is typed", async () => {
  const app = await openState("remote-empty");
  await app.press(control("remote-empty", "create"));
  const name = control("remote-empty", "preset-name");
  await app.waitFor(name);
  await app.type(name, "D");
  await app.keyboard.press("e");
  await app.keyboard.press("s");
  expect(app.value(name)).toBe("Des");
});

for (const [state, link] of [["quick-active", false], ["quick", true]] as const) {
  test(`the address of a running tunnel keeps its hint through status checks (${state})`, async () => {
    const app = await openUnit("tunnel-settings", { clock: {} }, { state });
    if (link) await app.press(control(state, "start"));
    await app.waitFor("text:Tunnel ready");
    const address = link ? FIXTURE_LINK : "https://quick.example.test";
    await app.hover(`text:${address}`);
    await app.clock.runFor(1000);
    expect(app.count(`text:${address}`)).toBe(2);
    for (let check = 0; check < 3; check++) {
      await app.clock.runFor(5000);
      expect(app.count(`text:${address}`)).toBe(2);
    }
  });
}
