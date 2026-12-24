import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { browserEmptyStateStates, initialHiddenPorts } from "../../src/ui/browser-empty-state.states";
import interactions from "../../units/browser-empty-state/interactions.json";
import reactDark from "../../units/browser-empty-state/react.dark.layout.json";
import reactLight from "../../units/browser-empty-state/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "browser-empty-state";
const grouped = `${unit}-grouped`;
const remote = `${unit}-remote`;
const allHidden = `${unit}-all-hidden`;
const announced = `${unit}-announced`;
const unavailable = "Impossible de vérifier les serveurs de développement actifs.";
const portID = (state: string, port: number) => `id:${state}-port-${port}`;
const hideLabel = (port: number) => `Masquer le port ${port} de cette liste`;

// The test host has no fonts and gives every letter one width, so these take another number of lines than in React.
const wrapping = new Set(["space", "remote", "narrow", "rtl"].flatMap((state) => ["title", "hint", "servers-title"].map((part) => `${unit}-${state}-${part}`)));

const openFixture = (colorScheme: "light" | "dark" = "light") => openUnit(unit, {
  height: 940, colorScheme, platform: "linux", clock: {},
});

async function play(app: App, outcome: string) {
  const replay = interactions.find(({ id }) => id === `${unit}-${outcome}`);
  if (!replay) throw new Error(`Unknown browser empty state interaction: ${outcome}`);
  for (const step of replay.steps) {
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("BrowserEmptyState", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's state heights and fills in ${scheme}`, async () => {
      const app = await openFixture(scheme);
      await app.waitFor(portID(grouped, 4300));
      await app.waitFor(`text:${unavailable}`);
      for (const id of [
        ...browserEmptyStateStates.flatMap(({ id }) => [id, `${id}-title`, `${id}-hint`]),
        `${grouped}-port-4300`, `${grouped}-hide-4300`, `${remote}-remote-only`, `${allHidden}-show-hidden`, `${unit}-unavailable-unavailable`,
      ]) {
        expect(react.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
        expect(app.layout(`id:${id}`)).not.toBeNull();
      }
      expectReferenceBoxes(app, { nodes: react.nodes.map((node) => {
        if (!wrapping.has(node.testID)) return node;
        const height = app.layout(`id:${node.testID}`)?.height ?? 0;
        const line = node.font.lineHeight;
        expect(height).toBeGreaterThanOrEqual(line);
        expect({ id: node.testID, besideLines: height % line }).toEqual({ id: node.testID, besideLines: node.bounds.height % line });
        return { ...node, bounds: { ...node.bounds, height } };
      }) });
    });
  }

  test("shows the reference text and the translated discovery status", async () => {
    const app = await openFixture();
    await app.waitFor(portID(grouped, 4300));
    await app.waitFor(`text:${unavailable}`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toContain("Navigateur Internet");
    expect(texts).toContain("Démarrés à l’instant");
  });

  test("names every visible server control and marks remote loopback as unavailable", async () => {
    const app = await openFixture();
    await app.waitFor(portID(remote, 4500));
    for (const state of browserEmptyStateStates) {
      for (const { candidate: server } of state.servers) {
        const row = portID(state.id, server.port);
        if (initialHiddenPorts.includes(server.port) || server.browserProcess) {
          expect(app.count(row)).toBe(0);
          continue;
        }
        const title = server.page?.title || server.command || server.address;
        const name = [
          state.space ? `${state.space.name} · Lab machine` : undefined,
          title,
          state.space ? "S’ouvre dans l’app de bureau" : undefined,
          title !== server.address ? server.address : undefined,
        ].filter(Boolean).join(" ");
        const accessibility = app.accessibility(row);
        expect(accessibility?.role).toBe("button");
        expect(accessibility?.name).toBe(name);
        expect(accessibility?.disabled).toBe(Boolean(state.remoteOnly && server.loopback));
        const hide = app.accessibility(`id:${state.id}-hide-${server.port}`);
        if (server.announced) expect(hide).toBeNull();
        else expect(hide).toMatchObject({ role: "button", name: hideLabel(server.port), disabled: false });
      }
    }
    expect(app.accessibility(`id:${grouped}-show-hidden`)).toMatchObject({ role: "button", name: "Afficher 1 port masqué" });
    expect(app.accessibility(`id:${allHidden}-show-hidden`)).toMatchObject({ role: "button", name: "Afficher 3 ports masqués" });
    const disabled = portID(remote, 4500);
    expect(app.accessibility(disabled)?.disabled).toBe(true);
    await app.press(disabled).catch((error) => {
      expect(error).toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    });
    expect(probeCount(app, `${remote}:onOpen`)).toBe(0);
    expect(probeCount(app, `${remote}:clear`)).toBe(0);
  });

  for (const outcome of ["opened", "keyboard-opened", "keyboard-space-opened", "announcement-opened"]) {
    test(`${outcome} opens the selected URL and clears announcements once`, async () => {
      const app = await openFixture();
      await play(app, outcome);
      const state = outcome === "announcement-opened" ? announced : grouped;
      const url = state === announced ? "http://localhost:4200" : "http://studio.example:4300/design";
      expect(app.texts()).toContain(url);
      expect(probeCount(app, `${state}:onOpen`)).toBe(1);
      expect(probeCount(app, `${state}:clear`)).toBe(1);
      const fetches = probeCount(app, `${state}:fetch`);
      await app.clock?.runFor(2_000);
      expect(probeCount(app, `${state}:fetch`)).toBe(fetches);
    });
  }

  test("hover shows the hide tooltip without opening or hiding the server", async () => {
    const app = await openFixture();
    await play(app, "hide-hovered");
    expect(app.texts()).toContain(hideLabel(4300));
    expect(probeCount(app, `${grouped}:onOpen`)).toBe(0);
    expect(probeCount(app, `${grouped}:hide:4300`)).toBe(0);
  });

  test("keyboard focus opens the hide tooltip without selecting the server", async () => {
    const app = await openFixture();
    await play(app, "hide-focused");
    expect(app.texts()).toContain(hideLabel(4300));
    expect(probeCount(app, `${grouped}:onOpen`)).toBe(0);
    expect(probeCount(app, `${grouped}:hide:4300`)).toBe(0);
  });

  for (const outcome of ["port-hidden", "keyboard-hidden"]) {
    test(`${outcome} hides only the chosen port and closes its tooltip`, async () => {
      const app = await openFixture();
      await play(app, outcome);
      expect(app.count(portID(grouped, 4300))).toBe(0);
      expect(app.count(portID(grouped, 4302))).toBe(1);
      expect(app.count(`id:${grouped}-hide-4300-tooltip`)).toBe(0);
      expect(probeCount(app, `${grouped}:hide:4300`)).toBe(1);
      expect(probeCount(app, `${grouped}:onOpen`)).toBe(0);
    });
  }

  test("reveals hidden ports, outside work, non-web pages and browser processes", async () => {
    const app = await openFixture();
    await play(app, "single-revealed");
    expect(app.count(`id:${grouped}-show-hidden`)).toBe(0);
    expect(probeCount(app, `${grouped}:show`)).toBe(1);
    await play(app, "all-revealed");
    for (const port of [4600, 4601, 4602]) expect(app.count(portID(allHidden, port))).toBe(1);
    expect(app.count(`id:${allHidden}-show-hidden`)).toBe(0);
    expect(probeCount(app, `${allHidden}:show`)).toBe(1);
  });

  test("refreshes visible discovery every 2 seconds and skips hidden panels and stopped spaces", async () => {
    const app = await openFixture();
    await app.waitFor(portID(grouped, 4300));
    expect(probeCount(app, `${grouped}:fetch`)).toBe(1);
    await app.clock?.runFor(2_000);
    expect(probeCount(app, `${grouped}:fetch`)).toBe(2);
    for (const state of [`${unit}-base`, `${unit}-stopped`, announced]) expect(probeCount(app, `${state}:fetch`)).toBe(0);
  });

  test("makes the hide control a 44-point target for coarse pointers", async () => {
    const app = await openUnit(`${unit}-mobile`, { height: 940, platform: "linux", clock: {} }, { pointer: "coarse" });
    const hide = `id:${grouped}-hide-4300`;
    await app.waitFor(hide);
    expect(app.layout(portID(grouped, 4300))?.height).toBe(44);
    expect(app.layout(hide)?.height).toBe(44);
    await app.press(hide);
    expect(probeCount(app, `${grouped}:hide:4300`)).toBe(1);
    expect(probeCount(app, `${grouped}:onOpen`)).toBe(0);
  });
});
