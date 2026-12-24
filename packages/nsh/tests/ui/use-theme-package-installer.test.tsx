import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { installerFixtureData, installerFixtureIDs as ids, themePackageInstallerStates } from "../../src/ui/use-theme-package-installer.states";
import interactions from "../../units/use-theme-package-installer/interactions.json";
import reactDark from "../../units/use-theme-package-installer/react.dark.layout.json";
import reactLight from "../../units/use-theme-package-installer/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { matchesReactColor } from "../helpers/react-box";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const UNIT = "use-theme-package-installer";
const selector = (id: string) => `id:${id}`;
const count = (app: App, probe: string) => probeCount(app, probe);
const once = (app: App, probe: string) => app.waitUntil(() => count(app, probe) === 1);

const errors = {
  invalid: "This file is not an OpenChamber theme.",
  locked: "A theme with the same ID is already installed from a file with another name",
  size: "Theme files must be no larger than 48 MB.",
  source: "Theme links install only from openchamber.dev.",
  download: "Could not download the theme.",
  save: "Could not save the theme.",
  changed: "The theme file changed while it was being installed.",
  connection: "The connected server changed.",
  unsupported: "Theme import is not available in VS Code.",
};

type TextReference = { nodes: (ReferenceNode & { text?: string | null })[] };

describe("useThemePackageInstaller", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the link prompt uses React's boxes, fills and text in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const reference: TextReference = react;
      // The dialog moves the focus just after it opens, and React's reference shows the focused control.
      const focused = reference.nodes.find((node) => node.testID === ids.cancel)?.background;
      await app.waitUntil(() => matchesReactColor(app.viewStyle(selector(ids.cancel))?.backgroundColor, focused));
      expectHeightsAndFills(app, reference);
      const texts = app.texts();
      for (const node of reference.nodes) {
        // React hides the word on the dialog's cross; NSH gives it as the button's name.
        if (node.text === "Close") expect(app.accessibility("label:Close")?.name).toBe(node.text);
        else if (node.text) expect(texts).toContain(node.text);
      }
      await expectHoverFill(app, reference, ids.accept);
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(interaction.from);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step) await app.hover(selector(step.hover));
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      switch (interaction.id) {
        case `${UNIT}-link-hover`:
          expect(app.shows(selector(ids.link))).toBe(true);
          expect(count(app, "take-link")).toBe(0);
          break;
        case `${UNIT}-link-to-replace`:
        case `${UNIT}-link-keyboard-install`:
          await once(app, "take-link");
          await once(app, `inspect:${installerFixtureData.url}`);
          expect(count(app, "import")).toBe(0);
          break;
        case `${UNIT}-next-link`:
          await app.waitFor("role:dialog[Install a theme from community.openchamber.dev?]");
          await once(app, "take-link");
          await app.press(selector(ids.accept));
          await app.waitUntil(() => count(app, "take-link") === 2);
          await once(app, "inspect:https://community.openchamber.dev/themes/forest.octheme");
          await once(app, "import");
          expect(count(app, "inspect")).toBe(1);
          break;
        case `${UNIT}-replaced`:
          await once(app, `replace:${installerFixtureData.id}:${installerFixtureData.revision}`);
          await once(app, `digest:${installerFixtureData.digest}`);
          await once(app, "import");
          await once(app, "result:true");
          expect(app.texts()).toContain(`Installed ${installerFixtureData.name}.`);
          expect(app.accessibility(selector(`${ids.toast}-close`))).toMatchObject({ role: "button", name: "Close" });
          break;
        case `${UNIT}-kept`:
          await once(app, "result:false");
          await app.waitFor(selector(ids.replace), { state: "gone" });
          expect(count(app, "import")).toBe(0);
          break;
        case `${UNIT}-fresh-installed`:
          await once(app, "start");
          await once(app, "inspect:file");
          await once(app, "import");
          await once(app, "result:true");
          expect(count(app, `replace:${installerFixtureData.id}:${installerFixtureData.revision}`)).toBe(0);
          break;
        default:
          await once(app, "take-link");
          await app.waitFor(selector(ids.link), { state: "gone" });
          expect(count(app, "inspect")).toBe(0);
      }
    });
  }

  test("the dialogs and their controls have accessible roles and names", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("role:dialog")?.name).toBe("Install a theme from openchamber.dev?");
    expect(app.accessibility("role:dialog")?.description).toContain("OpenChamber downloads the theme");
    for (const [id, name] of [[ids.cancel, "Cancel"], [ids.accept, "Install"]]) {
      expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name });
    }
    expect(app.accessibility("label:Close")?.role).toBe("button");
    await app.press(selector(ids.accept));
    await app.waitFor(selector(ids.link), { state: "gone" });
    await app.waitFor(selector(ids.replace));
    expect(app.accessibility("role:dialog")?.name).toBe(`Replace ${installerFixtureData.name}?`);
    for (const [id, name] of [[ids.keep, "Cancel"], [ids.confirm, "Replace"]]) {
      expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name });
    }
    expect(app.accessibility("label:Close")?.role).toBe("button");
  });

  test("the close button and backdrop each dismiss without inspecting a link", async () => {
    const close = await openUnit(UNIT);
    await close.press("label:Close");
    await once(close, "take-link");
    expect(count(close, "inspect")).toBe(0);
    const backdrop = await openUnit(UNIT);
    await backdrop.press(selector(ids.backdrop), { position: { x: 8, y: 8 } });
    await once(backdrop, "take-link");
    expect(count(backdrop, "inspect")).toBe(0);
  });

  test("accepting a stale link consumes it without inspection", async () => {
    const app = await openUnit(`${UNIT}-link-stale`);
    await app.press(selector(ids.accept));
    await once(app, "take-link");
    await app.waitFor(selector(ids.link), { state: "gone" });
    expect(count(app, "inspect")).toBe(0);
  });

  test("a pending inspection disables the fixture's install control", async () => {
    const app = await openUnit(`${UNIT}-busy`);
    await once(app, "inspect");
    expect(app.accessibility(selector(ids.start))).toMatchObject({ role: "button", name: "Importing theme…", disabled: true });
    await expect(app.press(selector(ids.start))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(count(app, "start")).toBe(1);
    expect(count(app, "import")).toBe(0);
  });

  test("the queue waits for the current replacement decision before inspecting another source", async () => {
    const app = await openUnit(`${UNIT}-replace`, {}, { queue: "true" });
    await app.waitFor(selector(ids.replace));
    await once(app, "inspect:file");
    expect(count(app, "inspect")).toBe(1);
    await app.keyboard.press("escape");
    await once(app, "result:false");
    await once(app, `inspect:${installerFixtureData.url}`);
    await once(app, "queued-result:true");
    expect(count(app, "inspect")).toBe(2);
    expect(count(app, "import")).toBe(1);
    expect(count(app, `replace:${installerFixtureData.id}:${installerFixtureData.revision}`)).toBe(0);
  });

  for (const [mode, message] of Object.entries(errors)) {
    test(`the ${mode} failure reports its reason and leaves the installer ready`, async () => {
      const app = await openUnit(`${UNIT}-${mode}`);
      await once(app, "result:false");
      await app.waitFor(selector(ids.toast));
      expect(app.texts().some((text) => text.startsWith(message))).toBe(true);
      expect(count(app, "import")).toBe(mode === "changed" || mode === "unsupported" ? 1 : 0);
      expect(app.shows(selector(ids.replace))).toBe(false);
      expect(app.accessibility(selector(ids.start))).toMatchObject({ name: "Browse themes", disabled: false });
    });
  }

  test("without an inspection adapter, the installer reports a save failure without writing", async () => {
    const app = await openUnit(`${UNIT}-success`, {}, { noAdapter: "true" });
    await once(app, "result:false");
    await app.waitFor(selector(ids.toast));
    expect(app.texts().some((text) => text.startsWith(errors.save))).toBe(true);
    expect(count(app, "import")).toBe(0);
  });

  for (const state of themePackageInstallerStates.filter(({ start }) => start === "link")) {
    test(`renders the link prompt in ${state.id}`, async () => {
      const app = await openUnit(state.id, { width: state.width, height: state.height });
      await app.waitFor(selector(ids.link));
      const host = state.id.endsWith("-unparsed") ? state.url : state.url.split("/")[2];
      expect(app.accessibility("role:dialog")?.name).toContain(host);
      if (state.locale === "ar") expect(app.accessibility("role:dialog")?.name).toContain("تثبيت سمة");
      expect(app.layout(selector(ids.link))?.clipped).toBe(false);
    });
  }
});
