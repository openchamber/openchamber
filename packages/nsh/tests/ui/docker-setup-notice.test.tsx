import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { dockerSetupNoticeStates, FAILURE_OUTPUT, LONG_FAILURE_OUTPUT } from "../../src/ui/docker-setup-notice.states";
import interactions from "../../units/docker-setup-notice/interactions.json";
import reactDark from "../../units/docker-setup-notice/react.dark.layout.json";
import reactLight from "../../units/docker-setup-notice/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const prefix = "docker-setup-notice";
const named = (part: string) => `${prefix}-${part}`;
const select = (part: string) => `id:${named(part)}`;
const english = (params: Record<string, string> = {}) => openUnit(prefix, { clock: {} }, { locale: "en", ...params });
const tabStops = [
  "failure-details-details", "failure-details-start", "failure-details-check",
  "install-all-start", "install-all-check", "install-cli-start", "start-colima-start", "start-colima-check",
  "start-desktop-start", "get-brew-link", "linux-install-link", "linux-install-check", "linux-start-copy",
];

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === named(name));
  if (!interaction) throw new Error(`No interaction for ${name}`);
  await app.waitFor(`id:${interaction.from}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("focus" in step && step.focus) {
      const tabs = tabStops.findIndex((part) => named(part) === step.focus) + 1;
      if (!tabs) throw new Error(`No tab stop for ${step.focus}`);
      for (let index = 0; index < tabs; index++) await app.keyboard.press("tab");
    }
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

async function advance(app: App, ms: number) {
  if (!app.clock) throw new Error("This test needs a manual clock");
  await app.clock.runFor(ms);
}

describe("DockerSetupNotice", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`renders each reference state with its height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(prefix, { colorScheme: scheme });
      await app.waitFor(select("matrix"));
      for (const { id, empty } of dockerSetupNoticeStates) {
        expect(app.count(`id:${id}-frame`)).toBe(1);
        expect(react.nodes.some((node: ReferenceNode) => node.testID === id)).toBe(!empty);
        expect(app.count(`id:${id}`)).toBe(empty ? 0 : 1);
      }
      expectHeightsAndFills(app, react);
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("exposes every kind of control with its visible name and keeps running actions out of the tab order", async () => {
    const app = await english();
    for (const [part, name] of [
      ["failure-details-details", "Show details"],
      ["install-all-start", "Install"], ["install-cli-start", "Install"],
      ["start-colima-start", "Start Colima"], ["start-desktop-start", "Open Docker Desktop"],
      ["get-brew-link", "Open brew.sh"], ["linux-install-link", "Open the install guide"],
      ["windows-install-link", "Open the install guide"],
      ["linux-start-copy", "Copy command"], ["permission-copy", "Copy command"], ["memory-colima-copy", "Copy command"],
      ["failure-details-check", "Check again"], ["failed-install-all-check", "Check again"],
    ]) {
      expect(app.accessibility(select(part))).toMatchObject({ role: "button", name, disabled: false });
    }
    expect(app.shows(select("running-install-all-check"))).toBe(false);
    expect(app.shows(select("failed-install-all-details"))).toBe(false);
    expect(app.accessibility(select("failure-details-failure"))?.role).toBe("alert");
  });

  test("opens and closes the details with the same keyboard focus or a second click", async () => {
    const app = await english();
    expect(app.shows(select("failure-details-output"))).toBe(false);
    await play(app, "details-open");
    expect(app.texts()).toContain(FAILURE_OUTPUT);
    await app.press(select("failure-details-details"));
    expect(app.shows(select("failure-details-output"))).toBe(false);
    await play(app, "details-close");
    expect(app.shows(select("failure-details-output"))).toBe(false);
    const keyboard = await english();
    await play(keyboard, "details-keyboard");
    expect(keyboard.shows(select("failure-details-output"))).toBe(false);
  });

  test("darkens the details label on hover and bounds a long output without dropping text", async () => {
    const app = await english();
    const before = app.spanStyle(`${select("failure-details-details")} >> text:Show details`).color;
    await play(app, "details-hover");
    expect(app.spanStyle(`${select("failure-details-details")} >> text:Show details`).color).not.toBe(before);
    await play(app, "long-output");
    expect(app.layout(select("failed-desktop-output"))?.height).toBe(160);
    expect(app.texts()).toContain(LONG_FAILURE_OUTPUT);
  });

  test("hides old details when retrying and sends the exact action once", async () => {
    const app = await english();
    await play(app, "details-retry");
    expect(probeCount(app, named("failure-details:start:install_cli"))).toBe(1);
    expect(app.shows(select("failure-details-output"))).toBe(false);
    expect(app.shows(select("failure-details-details"))).toBe(true);
  });

  test("disables a pending start without disabling Check again, and shows a refused start", async () => {
    const app = await english();
    await play(app, "starting-disabled");
    expect(app.accessibility(select("start-colima-start"))).toMatchObject({ role: "button", name: "Start Colima", disabled: true });
    await expect(app.press(select("start-colima-start"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, named("start-colima:start:start_colima"))).toBe(1);
    expect(app.enabled(select("start-colima-check"))).toBe(true);
    await play(app, "start-refusal");
    expect(probeCount(app, named("start-desktop:start:start_desktop"))).toBe(1);
    expect(app.accessibility(select("start-desktop-refusal"))?.role).toBe("alert");
    expect(app.texts()).toContain("Docker changed in the meantime. Check again.");
    expect(app.enabled(select("start-desktop-start"))).toBe(true);
  });

  for (const outcome of ["complete", "lost", "failed", "running"]) {
    test(`polls a started job every 2 seconds while it is running: ${outcome}`, async () => {
      const app = await english({ poll: outcome });
      await play(app, "started");
      expect(probeCount(app, named("install-all:start:install_all"))).toBe(1);
      expect(app.shows(select("install-all-check"))).toBe(false);
      await advance(app, 1_900);
      expect(probeCount(app, named("install-all:poll"))).toBe(0);
      await advance(app, 100);
      expect(probeCount(app, named("install-all:poll"))).toBe(1);
      expect(app.shows(select("install-all-failure"))).toBe(outcome === "failed");
      expect(app.shows(select("install-all-spinner"))).toBe(outcome === "running");
      await advance(app, 2_000);
      expect(probeCount(app, named("install-all:poll"))).toBe(outcome === "running" ? 2 : 1);
      expect(probeCount(app, named("install-all:onRecheck"))).toBe(outcome === "complete" || outcome === "lost" ? 1 : 0);
    });
  }

  test("copies the exact command once and clears its success mark after 2 seconds", async () => {
    const app = await english();
    await play(app, "command-copied");
    expect(probeCount(app, named("linux-start:copy:sudo systemctl start docker"))).toBe(1);
    await advance(app, 2_000);
    expect(app.shows(select("linux-start-copied"))).toBe(false);
    expect(app.shows(select("linux-start-copy-icon"))).toBe(true);
    const failed = await english({ copy: "fail" });
    await failed.press(select("permission-copy"));
    expect(failed.shows(select("permission-copied"))).toBe(false);
    expect(probeCount(failed, named("permission:copy:sudo usermod -aG docker $USER"))).toBe(1);
  });

  test("opens each guide at its exact URL and rechecks once from the keyboard", async () => {
    const app = await english();
    await play(app, "check-keyboard");
    expect(probeCount(app, named("failure-details:onRecheck"))).toBe(1);
    await play(app, "link");
    expect(probeCount(app, named("get-brew:link:https://brew.sh"))).toBe(1);
    await app.press(select("linux-install-link"));
    expect(probeCount(app, named("linux-install:link:https://docs.docker.com/engine/install/"))).toBe(1);
    await app.press(select("windows-install-link"));
    expect(probeCount(app, named("windows-install:link:https://docs.docker.com/desktop/setup/install/windows-install/"))).toBe(1);
  });

  test("keyboard activation starts setup, opens a guide, and copies once each", async () => {
    const start = await english();
    await play(start, "start-keyboard");
    expect(probeCount(start, named("failure-details:start:install_cli"))).toBe(1);
    const link = await english();
    await play(link, "link-keyboard");
    expect(probeCount(link, named("get-brew:link:https://brew.sh"))).toBe(1);
    const copy = await english();
    await play(copy, "copy-keyboard");
    expect(probeCount(copy, named("linux-start:copy:sudo systemctl start docker"))).toBe(1);
  });
});
