import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  exportDirectory, exportFilename, exportFrameHeight, exportHistory, exportSession, exportUnit,
  savedExportPath, sessionMarkdownExportState,
} from "../../src/ui/use-session-markdown-export.states";
import interactions from "../../units/use-session-markdown-export/interactions.json";
import reactDark from "../../units/use-session-markdown-export/react.dark.layout.json";
import reactLight from "../../units/use-session-markdown-export/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import type { ReferenceDump } from "../helpers/reference-a";

type ExportReference = { nodes: (ReferenceDump["nodes"][number] & { text?: string | null })[] };
const reference = { light: reactLight, dark: reactDark };
const select = (id: string, part: string) => `id:${id}-${part}`;
const rootLoad = `load:${exportDirectory}:${exportSession.id}`;
const exportText = "# Release notes";
const keys = new Map([["Tab", "tab"], ["Enter", "return"], ["Space", "space"], ["Escape", "escape"]]);

function openState(id: string, params: Record<string, string> = {}) {
  const state = sessionMarkdownExportState(id);
  return openUnit(state.id, { width: state.width, height: exportFrameHeight }, params);
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
  }
}

async function expectReference(app: App, react: ExportReference) {
  const ids = ["trigger", "popup", "header", "title", "description", "label", "checkbox", "footer", "cancel", "confirm"]
    .map((part) => `${exportUnit}-${part}`);
  for (const id of ids) expect(react.nodes.some((node) => node.testID === id)).toBe(true);
  expectHeightsAndFills(app, react, ids);
  const texts = app.texts();
  for (const node of react.nodes) {
    if (ids.includes(node.testID) && node.text) expect(texts).toContain(node.text);
  }
  for (const part of ["cancel", "confirm"]) await expectHoverFill(app, react, `${exportUnit}-${part}`);
}

describe("useSessionMarkdownExport", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the open dialog matches React's boxes, fills and text (${scheme})`, async () => {
      const app = await openUnit(exportUnit, { colorScheme: scheme });
      await app.waitFor(select(exportUnit, "popup"));
      await expectReference(app, reference[scheme]);
    });
  }

  test("names the modal and each control and starts with subtasks checked", async () => {
    const app = await openState(exportUnit);
    await app.waitFor(select(exportUnit, "checkbox"));
    expect(app.accessibility(select(exportUnit, "checkbox"))).toMatchObject({ role: "checkbox", name: "Include sub-agent tasks", checked: "true" });
    expect(app.accessibility(select(exportUnit, "cancel"))).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(select(exportUnit, "confirm"))).toMatchObject({ role: "button", name: "Export" });
    const hasExportDialog = (node: ReturnType<App["accessibility"]>): boolean =>
      node !== null && ((node.role === "dialog" && node.name === "Export Markdown") || node.children.some(hasExportDialog));
    expect(hasExportDialog(app.accessibility())).toBe(true);
    expect(app.texts()).toContain("This session has 1 sub-agent task. Include it in the export?");
    expect(probeCount(app, rootLoad)).toBe(0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openState(from);
      const checkbox = select(from, "checkbox");
      const popup = select(from, "popup");
      await play(app, steps);
      switch (id.slice(exportUnit.length + 1)) {
        case "opened":
          expect(probeCount(app, "trigger")).toBe(1);
          expect(app.accessibility(checkbox)?.checked).toBe("true");
          expect(probeCount(app, rootLoad)).toBe(0);
          break;
        case "keyboard-dismissed":
          await app.waitFor(popup, { state: "gone" });
          await app.keyboard.press("return");
          await app.waitFor(checkbox);
          expect(probeCount(app, "trigger")).toBe(2);
          expect(app.accessibility(checkbox)?.checked).toBe("true");
          expect(probeCount(app, rootLoad)).toBe(0);
          break;
        case "checkbox-focused":
          expect(app.accessibility(checkbox)?.checked).toBe("true");
          await app.keyboard.press("space");
          expect(app.accessibility(checkbox)?.checked).toBe("false");
          expect(probeCount(app, rootLoad)).toBe(0);
          break;
        case "unchecked":
        case "label-click":
        case "keyboard-unchecked":
          expect(app.accessibility(checkbox)?.checked).toBe("false");
          expect(probeCount(app, rootLoad)).toBe(0);
          break;
        case "cancelled":
        case "escaped":
        case "keyboard-cancelled":
          await app.waitFor(popup, { state: "gone" });
          expect(probeCount(app, rootLoad)).toBe(0);
          break;
        case "keyboard-confirmed":
          expect(probeCount(app, `format:${JSON.stringify({ title: exportSession.title, root: "export-root-message" })}`)).toBe(1);
          expect(probeCount(app, `load:${exportDirectory}:export-first`)).toBe(0);
          break;
        case "confirmed": {
          const state = sessionMarkdownExportState(from);
          const nested = { title: "Nested subtask", records: await exportHistory(state, "export-nested"), children: [] };
          const first = { title: "First subtask", records: await exportHistory(state, "export-first"), children: [nested] };
          const second = { title: "Untitled Sub-agent", records: await exportHistory(state, "export-second"), children: [] };
          expect(probeCount(app, `format:${JSON.stringify({ title: exportSession.title, root: "export-root-message", children: [first, second] })}`)).toBe(1);
          expect(probeCount(app, rootLoad)).toBe(1);
          expect(probeCount(app, `filename:${exportSession.title}`)).toBe(1);
          expect(probeCount(app, `save:${exportFilename}:${exportText}`)).toBe(1);
          expect(probeCount(app, `download:${exportFilename}:${exportText}`)).toBe(1);
          await app.waitFor(popup, { state: "gone" });
          break;
        }
        case "skipped-many":
          expect(app.texts()).toContain("Exported session, but skipped 2 sub-agent tasks that could not be loaded.");
          expect(probeCount(app, `load:${exportDirectory}:export-nested`)).toBe(0);
          expect(probeCount(app, `load:${exportDirectory}:export-second`)).toBe(1);
          break;
        case "skipped-one":
          expect(app.texts()).toContain("Exported session, but skipped 1 sub-agent task that could not be loaded.");
          break;
        case "reveal-failed":
          expect(probeCount(app, `reveal:${savedExportPath}`)).toBe(1);
          expect(probeCount(app, `download:${exportFilename}:${exportText}`)).toBe(0);
          expect(app.texts()).toContain("Failed to reveal path");
          break;
        case "hover-cancel":
        case "hover-confirm":
          expect(app.shows(popup)).toBe(true);
          expect(probeCount(app, rootLoad)).toBe(0);
          break;
        default:
          throw new Error(`Unexpected interaction: ${id}`);
      }
    });
  }

  test("backdrop dismisses and reopening restores the checked default", async () => {
    const app = await openState(exportUnit);
    await app.press(select(exportUnit, "checkbox"));
    await app.press(select(exportUnit, "backdrop"), { position: { x: 8, y: 8 } });
    await app.waitFor(select(exportUnit, "popup"), { state: "gone" });
    expect(probeCount(app, rootLoad)).toBe(0);
    await app.press(select(exportUnit, "trigger"));
    await app.waitFor(select(exportUnit, "checkbox"));
    expect(app.accessibility(select(exportUnit, "checkbox"))?.checked).toBe("true");
  });

  for (const [suffix, message, loads] of [
    ["missing-directory", "Nothing to export", 0],
    ["empty", "Nothing to export", 1],
    ["error", "Failed to load the complete session history", 1],
    ["download", "Session exported", 1],
  ] as const) {
    test(`${suffix} finishes without asking about subtasks`, async () => {
      const id = `${exportUnit}-${suffix}`;
      const app = await openState(id);
      await app.waitFor(select(id, suffix === "download" ? "success" : "error"));
      expect(app.shows(select(id, "popup"))).toBe(false);
      expect(app.texts()).toContain(message);
      expect(probeCount(app, rootLoad)).toBe(loads);
      expect(probeCount(app, `download:${exportFilename}:${exportText}`)).toBe(suffix === "download" ? 1 : 0);
    });
  }

  test("a pending history read has no dialog, export, or error yet", async () => {
    const app = await openState(`${exportUnit}-loading`);
    expect(probeCount(app, rootLoad)).toBe(1);
    for (const part of ["popup", "success", "error"]) expect(app.shows(select(`${exportUnit}-loading`, part))).toBe(false);
  });

  test("awaits lineage and uses the fuller cached tree", async () => {
    const app = await openState(exportUnit, { lineage: "ready" });
    await app.waitUntil(() => probeCount(app, `lineage:${exportSession.id}`) === 1);
    expect(app.shows(select(exportUnit, "popup"))).toBe(false);
    await app.press("id:lineage-ready");
    await app.waitFor(select(exportUnit, "popup"));
    expect(probeCount(app, `lineage:${exportSession.id}`)).toBe(1);
    expect(app.texts()).toContain("This session has 3 sub-agent tasks. Include them in the export?");
    expect(probeCount(app, rootLoad)).toBe(0);
  });

  test("lineage failure reports a load error without exporting", async () => {
    const app = await openState(exportUnit, { lineage: "fail" });
    await app.waitFor(select(exportUnit, "error"));
    expect(probeCount(app, `lineage:${exportSession.id}`)).toBe(1);
    expect(probeCount(app, rootLoad)).toBe(0);
    expect(app.shows(select(exportUnit, "popup"))).toBe(false);
    expect(app.texts()).toContain("Failed to load the complete session history");
  });

  test("the narrow dialog fits and the Arabic dialog mirrors its actions", async () => {
    const narrow = `${exportUnit}-narrow`;
    const rtl = `${exportUnit}-rtl`;
    const ltr = `${exportUnit}-many`;
    const narrowApp = await openState(narrow);
    await narrowApp.waitFor(select(narrow, "popup"));
    expect(narrowApp.layout(select(narrow, "popup"))?.width).toBe(264);
    const rtlApp = await openState(rtl);
    await rtlApp.waitFor(select(rtl, "popup"));
    const ltrApp = await openState(ltr);
    await ltrApp.waitFor(select(ltr, "popup"));
    const cancelX = (app: App, id: string) => app.layout(select(id, "cancel"))?.x ?? 0;
    const confirmX = (app: App, id: string) => app.layout(select(id, "confirm"))?.x ?? 0;
    expect(cancelX(rtlApp, rtl)).toBeGreaterThan(confirmX(rtlApp, rtl));
    expect(cancelX(ltrApp, ltr)).toBeLessThan(confirmX(ltrApp, ltr));
    expect(rtlApp.accessibility(select(rtl, "confirm"))?.name).not.toBe("Export");
  });

  test("the phone sheet sits against the bottom", async () => {
    const id = `${exportUnit}-sheet`;
    const app = await openState(id);
    await app.waitFor(select(id, "popup"));
    const popup = app.layout(select(id, "popup"));
    expect(popup?.width).toBe(390);
    expect((popup?.y ?? 0) + (popup?.height ?? 0)).toBe(exportFrameHeight);
  });
});
