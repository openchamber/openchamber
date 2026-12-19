import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import {
  remoteSessionRowCached,
  remoteSessionRowDirectory,
  remoteSessionRowStates,
} from "../../src/ui/remote-session-row.states";
import reactDark from "../../units/remote-session-row/react.dark.layout.json";
import reactLight from "../../units/remote-session-row/react.light.layout.json";
import { expectHoverFill } from "../helpers/reference-a";
import type { ReferenceDump, ReferenceNode } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import { PROBE_KEY } from "../../harness/probe";

const reference = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", ReferenceDump>;
const prefix = "remote-session-row";
const stateFor = (name: string) => {
  const state = remoteSessionRowStates.find(({ id }) => id === `${prefix}-${name}`);
  if (!state) throw new Error(`Missing row state ${name}`);
  return state;
};
const openCall = (name: string) => {
  const { id, remote, machine } = stateFor(name);
  return `${id}:open:${remote.id}:${machine?.id}`;
};
const menuKeys = {
  rename: "sessions.sidebar.session.menu.rename",
  pin: "sessions.sidebar.session.menu.pin",
  markDone: "sessions.sidebar.session.work.markDone",
  archive: "sessions.sidebar.bulkActions.archive",
  delete: "sessions.sidebar.bulkActions.delete",
} as const;

describe("RemoteSessionRow", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("remote-session-row", { colorScheme: scheme });
      for (const state of remoteSessionRowStates) {
        const { id } = state;
        const converted = Boolean(state.renderRow && remoteSessionRowCached(state));
        const parts = [`${id}-frame`, id, `${id}-mark`, `${id}-icon`, `${id}-title`, `${id}-status`, `${id}-session`];
        const required = converted
          ? [`${id}-frame`, `${id}-session`]
          : parts.filter((part) => part !== `${id}-session` && (part !== `${id}-status` || state.machine?.reach !== "online"));
        for (const part of parts) {
          const expected = reference[scheme].nodes.find((node: ReferenceNode) => node.testID === part);
          if (!required.includes(part)) {
            expect(expected).toBeUndefined();
            expect(app.count(`id:${part}`)).toBe(0);
            continue;
          }
          if (!expected) throw new Error(`Missing React layout for ${part}`);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });

    test(`a reachable row takes React's hover fill, ${scheme}`, async () => {
      const app = await openUnit("remote-session-row", { colorScheme: scheme });
      await expectHoverFill(app, reference[scheme], "remote-session-row-online");
      await expectHoverFill(app, reference[scheme], "remote-session-row-selected");
      await expectHoverFill(app, reference[scheme], "remote-session-row-offline");
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("remote-session-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("translates the status and accessible machine name with the Ukrainian catalog", async () => {
    const app = await openUnit("remote-session-row", {}, { lang: "uk" });
    const status = "На Studio Mac, офлайн";
    await app.waitUntil(() => app.texts().includes(status));
    expect(app.accessibility("id:remote-session-row-offline")?.name).toBe(`Release notes, ${status}`);
    expect(app.accessibility("id:remote-session-row-offline-icon")?.name).toBe("Машина: Studio Mac");
  });

  test("a reachable row is a button named by its title and status, and names its machine only on the server mark", async () => {
    const app = await openUnit("remote-session-row");
    const status = t("sessions.sidebar.machines.remoteOpen", { machine: "Laptop" });
    expect(app.accessibility("id:remote-session-row-online")).toMatchObject({
      role: "button",
      label: `Fix the sidebar sync, ${status}`,
      disabled: false,
    });
    expect(app.accessibility("id:remote-session-row-online-icon")).toMatchObject({
      role: "image",
      label: t("sessions.sidebar.group.machineNamed", { machine: "Laptop" }),
    });
    expect(app.shows("id:remote-session-row-online-status")).toBe(false);
  });

  test("a press opens the session on its machine and reports it opened only after navigation succeeds", async () => {
    const app = await openUnit("remote-session-row", { clock: {} }, { deferOpen: "remote-session-row-online" });
    const clock = app.clock;
    if (!clock) throw new Error("Expected a manual clock");
    await app.press("id:remote-session-row-online");
    expect(probeCount(app, openCall("online"))).toBe(1);
    expect(probeCount(app, "remote-session-row-online:onOpened")).toBe(0);
    clock.pause();
    await app.press("id:remote-session-row-online");
    expect(probeCount(app, openCall("online"))).toBe(2);
    expect(probeCount(app, "remote-session-row-online:onOpened")).toBe(0);
    await clock.runFor(1000);
    expect(probeCount(app, "remote-session-row-online:onOpened")).toBe(1);
    expect(probeCount(app, openCall("online"))).toBe(2);
  });

  test("an unreachable machine disables opening and shows the machine in the row", async () => {
    const app = await openUnit("remote-session-row");
    const status = t("sessions.sidebar.machines.remoteOffline", { machine: "Studio Mac" });
    expect(app.accessibility("id:remote-session-row-offline")).toMatchObject({
      role: "button",
      label: `Release notes, ${status}`,
      disabled: true,
    });
    expect(app.texts()).toContain(status);
    await app.press("id:remote-session-row-offline").catch(() => undefined);
    expect(probeCount(app, openCall("offline"))).toBe(0);
    expect(probeCount(app, "remote-session-row-offline:onOpened")).toBe(0);
  });

  test("a machine this window does not know falls back to the reported machine name and stays closed", async () => {
    const app = await openUnit("remote-session-row");
    expect(app.texts()).toContain(t("sessions.sidebar.machines.remoteOffline", { machine: "Old desktop" }));
    expect(app.accessibility("id:remote-session-row-unknown-machine")?.disabled).toBe(true);
    await app.press("id:remote-session-row-unknown-machine").catch(() => undefined);
    expect(probeCount(app, "remote-session-row-unknown-machine:onOpened")).toBe(0);
  });

  test("opens the cached session on its machine and keeps its title when the machine disconnects", async () => {
    const app = await openUnit("remote-session-row");
    const id = "remote-session-row-cached";
    const status = (key: "remoteOpen" | "remoteOffline") =>
      t(`sessions.sidebar.machines.${key}`, { machine: "Linux VM" });
    expect(app.accessibility(`id:${id}`)).toMatchObject({ label: `Latest cached title, ${status("remoteOpen")}`, disabled: false });
    expect(app.shows(`id:${id}-status`)).toBe(false);
    await app.press(`id:${id}`);
    await app.waitFor(`id:${id}-status`);
    expect(app.accessibility(`id:${id}`)).toMatchObject({ label: `Latest cached title, ${status("remoteOffline")}`, disabled: true });
    expect(app.texts()).toContain(status("remoteOffline"));
    await app.press(`id:${id}`).catch(() => undefined);
    expect(probeCount(app, openCall("cached"))).toBe(1);
    expect(probeCount(app, `${id}:onOpened`)).toBe(1);
  });

  test("a cached session with renderRow draws as a session row instead", async () => {
    const app = await openUnit("remote-session-row");
    for (const [name, ownsWork, archived, renderContext] of [
      ["rendered", true, false, "project"],
      ["rendered-child", false, true, "mixed-compact"],
    ] as const) {
      const state = stateFor(name);
      const id = state.id;
      expect(app.shows(`id:${id}-session`)).toBe(true);
      expect(app.shows(`id:${id}`)).toBe(false);
      const event = `${id}:render:`;
      const call = (app.storage()[PROBE_KEY] ?? "").split("\n").find((entry) => entry.startsWith(event));
      if (!call) throw new Error(`Missing renderer call for ${id}`);
      expect(JSON.parse(call.slice(event.length))).toEqual({
        kind: "session", key: state.remote.id, depth: state.depth, estimateSize: 32, mixed: state.mixed, remote: state.remote,
        node: { session: JSON.parse(JSON.stringify(remoteSessionRowCached(state))), children: [], worktree: null },
        ownsWork, projectId: null, ownerProjectId: null, groupDirectory: remoteSessionRowDirectory(state), ownerKey: null,
        selectionScopeKey: null, archived, renderContext, secondaryMeta: { place: "machine", machineName: state.machine?.name },
      });
    }
    expect(app.shows("id:remote-session-row-renderer-without-cache")).toBe(true);
    expect(app.shows("id:remote-session-row-renderer-without-cache-session")).toBe(false);
  });

  for (const key of ["enter", "space"]) {
    test(`${key} on the focused row opens it once and cannot open the next, offline row`, async () => {
      const app = await openUnit("remote-session-row");
      await app.keyboard.press("tab");
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      expect(probeCount(app, openCall("online"))).toBe(1);
      expect(probeCount(app, "remote-session-row-online:onOpened")).toBe(1);
      await app.keyboard.press("tab");
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      expect(probeCount(app, openCall("offline"))).toBe(0);
    });
  }

  test("a right click opens the menu with the status and every action disabled", async () => {
    const app = await openUnit("remote-session-row");
    await app.rightClick("id:remote-session-row-online");
    await app.waitFor("id:remote-session-row-online-menu-status");
    expect(app.texts()).toContain(t("sessions.sidebar.machines.remoteOpen", { machine: "Laptop" }));
    for (const [item, key] of Object.entries(menuKeys)) {
      expect(app.accessibility(`id:remote-session-row-online-menu-${item}`)).toMatchObject({
        role: "menuitem", name: t(key), disabled: true,
      });
    }
    await app.press("id:remote-session-row-online-menu-rename").catch(() => undefined);
    await app.keyboard.press("escape");
    await app.waitFor("id:remote-session-row-online-menu-rename", { state: "gone" });
    expect(probeCount(app, openCall("online"))).toBe(0);
  });

  test("Shift+F10 on the focused offline row opens its menu without opening the session", async () => {
    const app = await openUnit("remote-session-row");
    for (let step = 0; step < 4; step++) await app.keyboard.press("tab");
    await app.keyboard.press("shift+f10");
    await app.waitFor("id:remote-session-row-offline-menu-rename");
    await app.keyboard.press("down");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("enter");
    expect(app.shows("id:remote-session-row-offline-menu-rename")).toBe(true);
    await app.keyboard.press("escape");
    await app.waitFor("id:remote-session-row-offline-menu-rename", { state: "gone" });
    await app.keyboard.press("shift+f10");
    await app.waitFor("id:remote-session-row-offline-menu-rename");
    expect(probeCount(app, openCall("offline"))).toBe(0);
  });

  test("hovering the server mark shows the machine's name", async () => {
    const app = await openUnit("remote-session-row");
    await app.hover("id:remote-session-row-online-mark");
    await app.waitFor("id:remote-session-row-online-tooltip");
    expect(app.texts()).toContain(t("sessions.sidebar.group.machineNamed", { machine: "Laptop" }));
  });
});
