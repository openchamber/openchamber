import { describe, expect, test } from "nsh/test";

import { failingProxyUrl, outboundProxySettingsStates, pendingProxyUrl, proxyUrl } from "../../src/ui/outbound-proxy-settings.states";
import interactions from "../../units/outbound-proxy-settings/interactions.json";
import reactDark from "../../units/outbound-proxy-settings/react.dark.layout.json";
import reactLight from "../../units/outbound-proxy-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";

const unit = "outbound-proxy-settings";
const invalidMessage = "Enter an HTTP or HTTPS proxy URL without credentials or a path.";
const writeError = "Could not save the proxy setting. Try again.";
const help = "Applies to OpenChamber usage, the model and skill catalogs, and server update checks. Clear the URL to use the server launch environment again.";
const control = (state: string, part: string) => `id:${state}-${part}`;
const openFrame = (name: string, params = {}) => openUnit(unit, {}, { locale: "en", state: `${unit}-${name}`, ...params });

type ReferenceNode = {
  testID: string | null;
  bounds: { width: number; height: number };
  text: string | null;
  background: string | null;
  states?: { hover?: { background: string | null } };
};

const reference = { light: reactLight, dark: reactDark } satisfies Record<string, { nodes: ReferenceNode[] }>;

describe("OutboundProxySettings", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every state matches React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${unit}-empty-save`);
      // The states appear after the locale loads, so openUnit could not fit the window to them.
      await app.setViewport(1280, Math.max(800, Math.ceil(app.layout("id:fixture")?.height ?? 0)));
      await app.waitFor(`id:${unit}-rtl-save`);
      const nodes: ReferenceNode[] = reference[scheme].nodes;
      const texts = app.texts();
      for (const state of outboundProxySettingsStates) {
        const ids = [state.id, `${state.id}-frame`, `${state.id}-input`, `${state.id}-save`];
        if (state.setting.loadFailed || state.initialSubmitError) ids.push(`${state.id}-status`);
        for (const id of ids) {
          const expected = nodes.find((node) => node.testID === id);
          expect(expected?.testID).toBe(id);
          expect(app.count(`id:${id}`)).toBe(1);
          expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
            id, height: expected?.bounds.height, fill: expected?.background,
          });
          if (expected?.text) expect(texts).toContain(expected.text);
        }
        expect(app.value(control(state.id, "input"))).toBe(state.setting.draft);
      }
      expect(texts).toContain("Ausgehender Proxy");
      // Stacked under its label the field takes the row up to 256 px. Beside the label it keeps its own 222 px.
      for (const state of ["empty", "rtl"]) {
        const width = nodes.find((node) => node.testID === `${unit}-${state}-input`)?.bounds.width ?? Number.NaN;
        const drawn = app.layout(control(`${unit}-${state}`, "input"))?.width ?? Number.NaN;
        expect({ state, drawn, width, near: Math.abs(drawn - width) < 1 }).toEqual({ state, drawn, width, near: true });
      }
    });
  }

  test("labels the input, Save button and help button; Escape dismisses the help", async () => {
    const app = await openFrame("dirty");
    const field = app.accessibility("label:Proxy URL");
    expect(field).toMatchObject({ name: "Proxy URL", disabled: false });
    expect(field?.role).toBeUndefined();
    expect(app.value("label:Proxy URL")).not.toBeNull();
    expect(app.accessibility(`id:${unit}-dirty-save`)).toMatchObject({ role: "button", name: "Save", disabled: false });
    const info = "role:button[More information]";
    expect(app.accessibility(info)).toMatchObject({ role: "button", name: "More information", disabled: false });
    await app.press(info);
    await app.waitFor(`text:${help}`);
    expect(probeCount(app, `${unit}-dirty:save`)).toBe(0);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.texts().includes(help));
  });

  test("loading, failed loads and pending writes keep both controls disabled; unchanged values disable Save alone", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    for (const name of ["loading", "load-failed", "saving", "empty", "configured", "trimmed-unchanged"]) {
      const state = `${unit}-${name}`;
      const isLocked = ["loading", "load-failed", "saving"].includes(name);
      const input = `id:${state} >> label:Proxy URL`;
      expect(app.accessibility(input)?.disabled).toBe(isLocked);
      expect(app.accessibility(control(state, "save"))?.disabled).toBe(true);
      await expect(app.press(control(state, "save"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      if (isLocked) {
        await expect(app.type(input, "x")).rejects.toMatchObject({ message: `the input \`${input}\` is not editable` });
      } else {
        await app.submit(input);
      }
      expect(probeCount(app, `${state}:save`)).toBe(0);
    }
    expect(app.texts()).toContain("Could not load the proxy setting.");
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const name = interaction.from.slice(unit.length + 1);
      const app = await openFrame(name);
      const input = control(interaction.from, "input");
      const save = control(interaction.from, "save");
      const status = control(interaction.from, "status");
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const result = interaction.id.slice(unit.length + 1);
      const submitted = probeCount(app, `${interaction.from}:save`);
      if (result === "type-invalid") {
        expect(app.accessibility("label:Proxy URL")?.description).toBe(invalidMessage);
        expect(app.texts()).toContain(invalidMessage);
        expect(submitted).toBe(0);
      } else if (result === "edit-invalid") {
        expect(app.count(status)).toBe(0);
        expect(app.accessibility("label:Proxy URL")?.description ?? null).toBeNull();
        expect(submitted).toBe(0);
      } else if (result === "retry-save") {
        expect(app.texts()).toContain(writeError);
        expect(app.accessibility("label:Proxy URL")?.description).toBe(writeError);
        expect(app.value(input)).toBe(failingProxyUrl);
        expect(app.enabled(save)).toBe(true);
        expect(submitted).toBe(1);
        expect(probeCount(app, `${interaction.from}:value:${failingProxyUrl}`)).toBe(1);
      } else if (result === "begin-saving") {
        expect(app.accessibility("label:Proxy URL")?.disabled).toBe(true);
        expect(app.enabled(save)).toBe(false);
        expect(app.count(status)).toBe(0);
        expect(submitted).toBe(1);
        expect(probeCount(app, `${interaction.from}:value:${pendingProxyUrl}`)).toBe(1);
      } else if (result.endsWith("-hover")) {
        const part = result === "input-hover" ? "input" : "save";
        const nodes: ReferenceNode[] = reference.light.nodes;
        const hover = nodes.find((node) => node.testID === `${interaction.from}-${part}`)?.states?.hover;
        expect(hover?.background).toBeDefined();
        expectReactBox({ id: control(interaction.from, part), hover: app.viewStyle(control(interaction.from, part))?.backgroundColor ?? null }, {
          id: control(interaction.from, part), hover: hover?.background,
        });
        expect(submitted).toBe(0);
      } else if (result === "save-focus") {
        expect(submitted).toBe(0);
        await app.keyboard.press("space");
        expect(probeCount(app, `${interaction.from}:value:${proxyUrl}`)).toBe(1);
      } else {
        const value = result === "after-clear" ? "" : proxyUrl;
        expect(submitted).toBe(1);
        expect(probeCount(app, `${interaction.from}:value:${value}`)).toBe(1);
        expect(app.value(input)).toBe(value);
        expect(app.enabled(save)).toBe(false);
        expect(app.count(status)).toBe(0);
      }
    });
  }

  test("trims a valid IPv6 origin for the write, then shows the saved normalized origin", async () => {
    const app = await openFrame("empty");
    const input = `id:${unit}-empty-input`;
    const origin = "https://[::1]:8443/";
    await app.type(input, ` ${origin} `);
    await app.submit(input);
    expect(probeCount(app, `${unit}-empty:save`)).toBe(1);
    expect(probeCount(app, `${unit}-empty:value:${origin}`)).toBe(1);
    expect(app.value(input)).toBe("https://[::1]:8443");
  });

  test("rejects unsupported schemes, credentials, query, fragment and malformed port without writing", async () => {
    const app = await openFrame("empty");
    const input = `id:${unit}-empty-input`;
    for (const url of ["socks5://proxy.example", "http://name@proxy.example", `${proxyUrl}?x`, `${proxyUrl}#x`, "http://proxy.example:65536"]) {
      await app.clear(input);
      await app.type(input, url);
      await app.submit(input);
      expect(app.texts()).toContain(invalidMessage);
      expect(probeCount(app, `${unit}-empty:save`)).toBe(0);
    }
  });

  test("a rejected write leaves the draft editable and an edit clears its error", async () => {
    const app = await openFrame("dirty", { write: "reject" });
    const input = `id:${unit}-dirty-input`;
    await app.press(`id:${unit}-dirty-save`);
    await app.waitFor(`id:${unit}-dirty-status`);
    expect(app.texts()).toContain(writeError);
    expect(app.value(input)).toBe(proxyUrl);
    expect(probeCount(app, `${unit}-dirty:value:${proxyUrl}`)).toBe(1);
    await app.type(input, "/");
    expect(app.value(input)).toBe(`${proxyUrl}/`);
    expect(app.count(`id:${unit}-dirty-status`)).toBe(0);
  });

  test("the field stops accepting text at 2048 characters", async () => {
    const app = await openFrame("empty");
    const input = `id:${unit}-empty-input`;
    await app.paste(input, { text: "x".repeat(2050) });
    expect(app.value(input)?.length).toBe(2048);
  });
});
