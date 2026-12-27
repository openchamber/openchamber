import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { fileTreeUploadStates, uploadDirectory, uploadNames, uploadParts, uploadPendingNames, uploadRoot, uploadStateOf, uploadUnit } from "../../src/ui/use-file-tree-upload.states";
import interactions from "../../units/use-file-tree-upload/interactions.json";
import reactDark from "../../units/use-file-tree-upload/react.dark.layout.json";
import reactLight from "../../units/use-file-tree-upload/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const reference = { light: reactLight, dark: reactDark };
const id = (part: string) => `id:${uploadUnit}-${part}`;
const callsFor = (app: App, file: string, overwrite: boolean) =>
  probeCount(app, `upload:${uploadDirectory}${file}:${uploadRoot}:${overwrite}`);

const openState = (stateId = uploadUnit, colorScheme: "light" | "dark" = "light", params: Record<string, string> = {}) => {
  const { width, height } = uploadStateOf(stateId);
  return openUnit(stateId, { width, height, colorScheme, platform: "linux", clock: {} }, params);
};

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("press" in step && step.press) {
      const target = `id:${step.press}`;
      if (app.enabled(target)) await app.press(target);
      else await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("useFileTreeUpload", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`conflict dialog matches the React boxes and texts in ${scheme}`, async () => {
      const app = await openState(uploadUnit, scheme);
      await app.waitFor(id("replace"));
      await app.clock?.runFor(250);
      for (const part of ["frame", "backdrop", "choose", ...uploadParts]) {
        expect(reference[scheme].nodes.some((node: { testID: string }) => node.testID === `${uploadUnit}-${part}`)).toBe(true);
      }
      expectReferenceBoxes(app, reference[scheme]);
      for (const node of reference[scheme].nodes) {
        if (node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }

  test("dialog, title and buttons have their accessible names and roles", async () => {
    const app = await openState();
    await app.waitFor(id("replace"));
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Replace existing files?",
      description: `Files with these names already exist in ${uploadDirectory}. Replacing them cannot be undone.`,
    });
    expect(app.accessibility(id("title"))?.role).toBe("header");
    expect(app.accessibility(id("cancel"))).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(id("replace"))).toMatchObject({ role: "button", name: "Replace" });
    expect(app.accessibility("label:Close")?.role).toBe("button");
    expect(app.accessibility()?.children.some((node) => node.name === "Upload files")).toBe(false);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openState(interaction.from);
      await play(app, interaction.steps);
      const popup = `id:${interaction.from}-popup`;
      if (interaction.id.endsWith("-opened")) {
        expect(app.shows(popup)).toBe(true);
        expect(probeCount(app, `choose:${interaction.from}`)).toBe(1);
        for (const name of uploadNames) expect(callsFor(app, name, false)).toBe(1);
      } else if (interaction.id.endsWith("-hover")) {
        const hovered = interaction.steps.flatMap((step) => "hover" in step && step.hover ? [step.hover] : [])[0];
        expectReactBox({ id: hovered, hover: app.viewStyle(`id:${hovered}`)?.backgroundColor ?? null }, {
          id: hovered, hover: referenceState(reference.light, hovered, "hover"),
        });
      } else if (interaction.id.endsWith("-disabled-pressed")) {
        expect(app.shows(popup)).toBe(true);
        for (const action of ["cancel", "replace"]) {
          expect(app.enabled(`id:${interaction.from}-${action}`)).toBe(false);
          expect(app.accessibility(`id:${interaction.from}-${action}`)?.disabled).toBe(true);
        }
        for (const name of uploadNames) expect(callsFor(app, name, true)).toBe(0);
      } else {
        const replaced = interaction.id.endsWith("-replaced");
        await app.waitUntil(() => !app.shows(popup));
        for (const name of uploadNames) {
          expect(callsFor(app, name, false)).toBe(1);
          expect(callsFor(app, name, true)).toBe(replaced ? 1 : 0);
        }
        expect(probeCount(app, `refresh:${uploadDirectory}`)).toBe(replaced ? 1 : 0);
        expect(probeCount(app, `invalidate:url:default:${uploadNames.map((name) => uploadDirectory + name).join(",")}`))
          .toBe(replaced ? 1 : 0);
        expect(app.accessibility(id("choose"))).toMatchObject({ role: "button", name: "Upload files" });
      }
    });
  }

  test("pressing Close or pressing the backdrop dismisses without overwriting", async () => {
    for (const target of ["label:Close", id("backdrop")]) {
      const app = await openState();
      await app.waitFor(id("popup"));
      await app.press(target, target === id("backdrop") ? { position: { x: 8, y: 8 } } : undefined);
      await app.waitUntil(() => !app.shows(id("popup")));
      for (const name of uploadNames) expect(callsFor(app, name, true)).toBe(0);
    }
  });

  test("the picker is multiple, cancellation makes no request and picked bytes reach the target", async () => {
    const stateId = `${uploadUnit}-idle`;
    const app = await openState(stateId, "light", { picker: "true" });
    const choose = `id:${stateId}-choose`;
    const name = "picked.txt";
    app.onPick(() => null);
    await app.press(choose);
    expect(app.picks()).toMatchObject([{ kind: "files", multiple: true }]);
    expect(callsFor(app, name, false)).toBe(0);
    expect(app.shows(`id:${stateId}-popup`)).toBe(false);

    app.onPick(() => [{ name, type: "text/plain", data: new TextEncoder().encode("picked bytes") }]);
    await app.press(choose);
    await app.waitFor(`id:${stateId}-file-1`);
    expect(app.texts()).toContain(name);
    expect(callsFor(app, name, false)).toBe(1);
    expect(probeCount(app, "picked:picked.txt:picked bytes")).toBe(1);
    expect(probeCount(app, `choose:${stateId}`)).toBe(2);
  });

  test("at most 3 uploads start together and another upload cannot start while they are pending", async () => {
    const stateId = `${uploadUnit}-loading`;
    const app = await openState(stateId);
    const choose = `id:${stateId}-choose`;
    await app.waitUntil(() => callsFor(app, uploadPendingNames[2], false) === 1);
    expect(app.enabled(choose)).toBe(false);
    await expect(app.press(choose)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `choose:${stateId}`)).toBe(0);
    for (const name of uploadPendingNames.slice(0, 3)) expect(callsFor(app, name, false)).toBe(1);
    expect(callsFor(app, uploadPendingNames[3], false)).toBe(0);
    expect(app.shows(`id:${stateId}-popup`)).toBe(false);
  });

  test("when uploadFile is absent there is no control or dialog", async () => {
    const stateId = `${uploadUnit}-unavailable`;
    const app = await openState(stateId);
    expect(app.shows(`id:${stateId}-frame`)).toBe(true);
    expect(app.shows(`id:${stateId}-choose`)).toBe(false);
    expect(app.shows(`id:${stateId}-popup`)).toBe(false);
  });

  test("a partial success refreshes once and retries only the conflicting files", async () => {
    const stateId = `${uploadUnit}-partial`;
    const app = await openState(stateId);
    await app.waitFor(`id:${stateId}-replace`);
    expect(app.texts()).toContain("Files without conflicts were uploaded");
    expect(probeCount(app, `refresh:${uploadDirectory}`)).toBe(1);
    await app.press(`id:${stateId}-replace`);
    await app.waitFor(`id:${stateId}-notice-2-title`);
    expect(app.texts()).toContain("Files uploaded");
    expect(callsFor(app, "saved.txt", false)).toBe(1);
    expect(callsFor(app, "saved.txt", true)).toBe(0);
    for (const name of uploadNames) expect(callsFor(app, name, true)).toBe(1);
    expect(probeCount(app, `refresh:${uploadDirectory}`)).toBe(2);
  });

  const failures = [
    ["too-large", "clip.mp4 is larger than the 100.0 MB upload limit"],
    ["os-permission", "read-only.txt could not be saved because the folder is not writable"],
    ["outside-workspace", "outside.txt could not be saved because the folder is outside the open project"],
    ["not-found", "missing.txt could not be saved because the folder no longer exists"],
    ["unknown", "forbidden.txt could not be uploaded"],
    ["unsuccessful", "incomplete.txt could not be uploaded"],
    ["unnamed", "Some files could not be uploaded"],
    ["too-large-no-limit", "clip.mp4 could not be uploaded"],
    ["invalid", "../escape.txt could not be uploaded"],
  ] as const;
  for (const [state, message] of failures) {
    test(`${state} failure reports its message and never refreshes the directory`, async () => {
      const stateId = `${uploadUnit}-${state}`;
      const app = await openState(stateId);
      await app.waitFor(`id:${stateId}-notice-title`);
      expect(app.texts()).toContain(message);
      expect(probeCount(app, `refresh:${uploadDirectory}`)).toBe(0);
      expect(app.shows(`id:${stateId}-popup`)).toBe(false);
      if (state === "invalid") expect(callsFor(app, "../escape.txt", false)).toBe(0);
    });
  }

  for (const [state, remainder] of [["batch-single", "and 1 more file failed"], ["batch-plural", "and 3 more files failed"]]) {
    test(`${state} reports the first 3 failures with a count for the rest`, async () => {
      const stateId = `${uploadUnit}-${state}`;
      const app = await openState(stateId);
      await app.waitFor(`id:${stateId}-notice-description`);
      expect(app.texts()).toContain("Some files could not be uploaded");
      const lines = [...failures.slice(0, 3).map(([, message]) => message), remainder];
      expect(app.texts().filter((text) => lines.includes(text))).toEqual(lines);
    });
  }

  for (const state of fileTreeUploadStates.filter(({ id: stateId }) => /-(narrow|rtl|overflow)$/.test(stateId))) {
    test(`${state.id} displays the actual conflict list within the frame`, async () => {
      const app = await openState(state.id);
      await app.waitFor(`id:${state.id}-file-1`);
      const list = app.layout(`id:${state.id}-files`);
      expect(list?.height).toBeLessThanOrEqual(208);
      expect(app.layout(`id:${state.id}-popup`)?.width).toBeLessThanOrEqual(state.width - 32);
      expect(app.texts()).toContain(state.initial[0].name);
      if (state.direction === "rtl") {
        expect(app.accessibility("role:dialog")?.name).toBe("استبدال الملفات الموجودة؟");
        const cancel = app.layout(`id:${state.id}-cancel`)?.x ?? 0;
        const replace = app.layout(`id:${state.id}-replace`)?.x ?? 0;
        expect(cancel).toBeGreaterThan(replace);
      }
    });
  }

  test("the phone dialog is a full-width bottom sheet", async () => {
    const stateId = `${uploadUnit}-phone`;
    const app = await openState(stateId);
    await app.waitFor(`id:${stateId}-replace`);
    const popup = app.layout(`id:${stateId}-popup`);
    const { width, height } = uploadStateOf(stateId);
    expect(popup?.width).toBe(width);
    expect((popup?.y ?? 0) + (popup?.height ?? 0)).toBe(height);
  });
});
