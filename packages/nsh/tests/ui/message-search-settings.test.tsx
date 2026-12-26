import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { messageSearchSettingsStates } from "../../src/ui/message-search-settings.states";
import interactions from "../../units/message-search-settings/interactions.json";
import reactDark from "../../units/message-search-settings/react.dark.layout.json";
import reactLight from "../../units/message-search-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

type TextReferenceNode = ReferenceDump["nodes"][number] & { text?: string | null };

const unit = "message-search-settings";
const enabledLabel = "Search messages across conversations";
const checking = "Checking the index…";
const off = "Search is off. Nothing is indexed.";
const offWithFile = "Search is off. The index on disk takes 16 MB.";
const ready = "Conversations indexed: 48, messages: 540. 2.5 MB on disk.";
const empty = "Conversations indexed: 0, messages: 0. 0 MB on disk.";
const unsupported = "This server has no SQLite, so it cannot keep a search index.";
const failed = "The index could not be opened. Rebuilding it usually helps.";
const error = "Could not read the index status.";
const indexing = "Indexing conversations: 14 of 48. 2.5 MB on disk.";
const info = "Keeps a small index of your messages and agent replies next to the settings, so search finds them instantly. It stays on the machine running OpenChamber and is never sent anywhere.";

const states = new Map(Object.entries({
  base: { status: off, disabled: true },
  loading: { status: checking, disabled: true },
  error: { status: error, disabled: true },
  unsupported: { status: unsupported, disabled: true },
  "unsupported-enabled": { status: unsupported, disabled: true },
  "off-with-file": { status: offWithFile, disabled: false },
  "turning-off": { status: "Search is off. The index on disk takes 2.5 MB.", disabled: true },
  "turning-on": { status: checking, disabled: true },
  "on-without-index": { status: checking, disabled: false },
  failed: { status: failed, disabled: false },
  indexing: { status: indexing, disabled: false },
  "indexing-then-ready": { status: indexing, disabled: false },
  ready: { status: ready, disabled: false },
  "empty-index": { status: empty, disabled: false },
  deleting: { status: offWithFile, disabled: true },
  rebuilding: { status: ready, disabled: true },
  "delete-error": { status: offWithFile, disabled: false },
  narrow: { status: "Conversations indexed: 12345678, messages: 1234567890. 2.5 MB on disk.", disabled: false },
  rtl: { status: "المحادثات المفهرسة: 48، الرسائل: 540.", disabled: false },
}));

function expectedState(id: string) {
  const expected = states.get(id.slice(unit.length + 1));
  if (!expected) throw new Error(`Missing expectations for ${id}`);
  return expected;
}

function openState(id: string) {
  return openUnit(unit, { clock: {} }, { state: id });
}

function selector(id: string, part: string) {
  return `id:${id}-${part}`;
}

async function play(app: App, scenario: { steps: { press?: string; hover?: string; waitFor?: string; key?: string }[] }) {
  for (const step of scenario.steps) {
    if (step.press) await app.press(`id:${step.press}`);
    else if (step.hover) await app.hover(`id:${step.hover}`);
    else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if (step.key) await app.keyboard.press(step.key === " " ? "space" : step.key.toLowerCase());
  }
}

describe("MessageSearchSettings", () => {
  for (const [scheme, dump] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default fixture matches the React height, fill, and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`text:${off}`);
      const reference: { nodes: TextReferenceNode[] } = dump;
      const base = `${unit}-base`;
      const nodes = reference.nodes.filter((node) => node.testID.startsWith(`${base}-`));
      for (const part of ["frame", "row", "checkbox", "info", "action", "status"]) {
        expect(nodes.find((node) => node.testID === `${base}-${part}`)).toBeDefined();
      }
      expectReferenceBoxes(app, { nodes });
      const texts = app.texts();
      expect(texts).toContain("Message search");
      expect(texts).toContain("Search index");
      expect(texts).toContain(off);
      for (const node of nodes) {
        if (node.testID !== `${base}-frame` && node.text) expect(texts).toContain(node.text);
      }
    });
  }

  for (const entry of messageSearchSettingsStates) {
    const name = entry.id.slice(unit.length + 1);
    test(`${name} shows the status and names each control`, async () => {
      const app = await openState(entry.id);
      const expected = expectedState(entry.id);
      await app.waitUntil(() => app.texts().some((text) => text.includes(expected.status)));
      const actionLabel = entry.props.working ? "Working…" : entry.props.messageSearchEnabled ? "Rebuild index" : "Delete index";
      const translated = entry.locale === "ar";
      const row = app.accessibility(selector(entry.id, "row"));
      expect(row?.role).toBe("button");
      expect(row?.name).toContain(translated ? "البحث في الرسائل عبر المحادثات" : enabledLabel);
      expect(row?.pressed).toBe(String(entry.props.messageSearchEnabled));
      const disabled = entry.id.includes("unsupported");
      expect(app.accessibility(selector(entry.id, "checkbox"))).toMatchObject({
        role: "checkbox",
        name: translated ? "البحث في الرسائل عبر المحادثات" : enabledLabel,
        checked: String(entry.props.messageSearchEnabled),
      });
      expect(Boolean(app.accessibility(selector(entry.id, "checkbox"))?.disabled)).toBe(disabled);
      expect(app.accessibility(selector(entry.id, "info"))?.role).toBe("button");
      expect(app.accessibility(selector(entry.id, "info"))?.name).toBe(translated ? "مزيد من المعلومات" : "More information");
      expect(app.accessibility(selector(entry.id, "action"))?.role).toBe("button");
      expect(app.accessibility(selector(entry.id, "action"))?.name).toBe(translated ? "إعادة بناء الفهرس" : actionLabel);
      expect(app.enabled(selector(entry.id, "action"))).toBe(!expected.disabled);
    });
  }

  for (const scenario of interactions) {
    const kind = scenario.id.slice(unit.length + 1);
    test(kind, async () => {
      const app = await openState(scenario.from);
      const expected = expectedState(scenario.from);
      await app.waitFor(`text:${expected.status}`);
      await play(app, scenario);
      const checkbox = selector(scenario.from, "checkbox");
      const hint = selector(scenario.from, "hint");
      if (kind.startsWith("row-")) {
        await app.waitFor(`text:${ready}`);
        expect(app.accessibility(checkbox)?.checked).toBe("true");
        expect(probeCount(app, "enabled:true")).toBe(1);
      } else if (kind === "checkbox-press" || kind === "checkbox-space") {
        await app.waitFor("text:Search is off. The index on disk takes 2.5 MB.");
        expect(app.accessibility(checkbox)?.checked).toBe("false");
        expect(probeCount(app, "enabled:false")).toBe(1);
      } else if (kind === "checkbox-enter") {
        expect(app.accessibility(checkbox)?.checked).toBe("true");
        expect(probeCount(app, "enabled:false")).toBe(0);
      } else if (kind.startsWith("rebuild-")) {
        await app.waitFor(`text:${empty}`);
        expect(probeCount(app, "rebuild")).toBe(1);
      } else if (kind.startsWith("delete-") || kind === "failed-delete") {
        await app.waitFor(`text:${kind === "failed-delete" ? error : off}`);
        expect(probeCount(app, "delete")).toBe(1);
        expect(app.enabled(selector(scenario.from, "action"))).toBe(false);
      } else {
        if (kind === "hint-escape") await app.waitUntil(() => !app.shows(hint));
        else expect(app.shows(hint)).toBe(true);
        if (kind !== "hint-escape") expect(app.texts()).toContain(info);
        expect(probeCount(app, "enabled:true")).toBe(0);
        expect(probeCount(app, "enabled:false")).toBe(0);
      }
    });
  }

  test("disabled controls do not toggle or delete", async () => {
    const id = `${unit}-unsupported`;
    const app = await openState(id);
    await app.waitFor(`text:${unsupported}`);
    for (const part of ["row", "checkbox", "action"]) {
      const control = selector(id, part);
      expect(app.enabled(control)).toBe(false);
      await expect(app.press(control)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(probeCount(app, "enabled:true")).toBe(0);
    expect(probeCount(app, "delete")).toBe(0);
  });

  test("a working rebuild remains disabled", async () => {
    const id = `${unit}-rebuilding`;
    const app = await openState(id);
    await app.waitFor(`text:${ready}`);
    await expect(app.press(selector(id, "action"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "rebuild")).toBe(0);
  });

  test("polls until backfill settles, then stops", async () => {
    const app = await openState(`${unit}-indexing-then-ready`);
    await app.waitFor(`text:${indexing}`);
    expect(probeCount(app, "read")).toBe(1);
    await app.clock?.runFor(1_900);
    expect(probeCount(app, "read")).toBe(1);
    await app.waitFor(`text:${ready}`);
    await app.clock?.runFor(4_000);
    expect(probeCount(app, "read")).toBe(2);
  });

  test("the switch keeps the focus while the index status answers, so Return turns it back", async () => {
    const id = `${unit}-base`;
    const app = await openState(id);
    await app.waitFor(`text:${off}`);
    await app.press(selector(id, "row"));
    await app.clock?.runFor(5_000);
    await app.keyboard.press("return");
    expect(probeCount(app, "enabled:true")).toBe(1);
    expect(probeCount(app, "enabled:false")).toBe(1);
  });
});
