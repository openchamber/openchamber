import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { createDiagramSession } from "../../src/ui/diagram-editor-session";
import { diagramEditorPolicyCases, diagramEditorStates } from "../../src/ui/diagram-editor.states";
import reactDark from "../../units/diagram-editor/react.dark.layout.json";
import reactLight from "../../units/diagram-editor/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID?: string;
  bounds: { height: number };
  background?: string | null;
};

function editorEvent(event: { event: string; xml?: string | number; error?: string }, token = "current") {
  return JSON.stringify([token, JSON.stringify(event)]);
}

function openSession(options: {
  xml?: string;
  dark?: boolean;
  readOnly?: boolean;
  takeTemplate?: () => boolean;
  schedule?: (run: () => void, delay: number) => () => void;
} = {}) {
  const actions: unknown[] = [];
  const changes: string[] = [];
  const xml = options.xml ?? "<mxfile/>";
  let latest = xml;
  const session = createDiagramSession({
    token: "current",
    xml,
    dark: options.dark ?? false,
    readOnly: options.readOnly ?? false,
    latestXml: () => latest,
    takeTemplate: options.takeTemplate ?? (() => false),
    schedule: options.schedule,
    send: (data) => {
      const envelope: unknown[] = JSON.parse(data);
      expect(envelope[0]).toBe("current");
      actions.push(envelope[1]);
    },
    onChange: (value) => {
      latest = value;
      changes.push(value);
    },
  });
  return { ...session, actions, changes, getXml: () => latest };
}

describe("DiagramEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws the frames and editor with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("diagram-editor", { colorScheme: scheme });
      for (const { id } of diagramEditorStates) {
        for (const testID of [`${id}-frame`, id, `${id}-canvas`]) {
          const expected = react.nodes.find((node: ReferenceNode) => node.testID === testID);
          expect({ testID, found: expected !== undefined }).toEqual({ testID, found: true });
          if (!expected) continue;
          expect(app.count(`id:${testID}`)).toBe(1);
          expectReactBox({
            testID,
            height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
        }
      }
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("names the editor and makes no changes before the page has loaded", async () => {
    const app = await openUnit("diagram-editor");
    for (const { id } of diagramEditorStates) {
      expect(app.accessibility(`id:${id}-canvas`)).toMatchObject({ role: "group", name: "Diagrams.net" });
      expect(probeCount(app, `${id}-change`)).toBe(0);
    }
  });

  test("does not mount the external editor when policy is on or unknown", async () => {
    const app = await openUnit("diagram-editor", {}, { state: "diagram-editor-policy" });
    for (const { id } of diagramEditorPolicyCases) {
      expect(app.count(`id:${id}`)).toBe(1);
      expect(app.count(`id:${id}-canvas`)).toBe(0);
    }
  });

  test("switching files updates the XML handle and enabling policy removes an already mounted editor", async () => {
    const app = await openUnit("diagram-editor", {}, { state: "diagram-editor-file-switch" });
    const canvas = "id:diagram-editor-switched-canvas";
    await app.waitFor(canvas);
    await app.press("id:diagram-editor-read");
    expect(probeCount(app, "xml-current:true")).toBe(1);
    await app.press("id:diagram-editor-switch");
    await app.press("id:diagram-editor-read");
    expect(probeCount(app, "xml-current:true")).toBe(2);
    await app.press("id:diagram-editor-revoke");
    expect(app.count(canvas)).toBe(0);
  });

  test("loads the file, accepts each autosave once, and ignores stale or malformed messages", () => {
    const session = openSession();
    session.receive(editorEvent({ event: "init" }, "old-page"));
    session.receive(editorEvent({ event: "autosave", xml: "too soon" }));
    session.receive("not JSON");
    expect(session.actions).toEqual([]);
    expect(session.changes).toEqual([]);

    session.receive(editorEvent({ event: "init" }));
    session.receive(editorEvent({ event: "init" }));
    expect(session.actions).toEqual([{ action: "load", xml: "<mxfile/>", autosave: true }]);
    session.receive(editorEvent({ event: "load" }));
    session.receive(editorEvent({ event: "autosave", xml: 123 }));
    session.receive(editorEvent({ event: "autosave", xml: "<mxfile>edited</mxfile>" }));
    expect(session.changes).toEqual(["<mxfile>edited</mxfile>"]);
    expect(session.getXml()).toBe("<mxfile>edited</mxfile>");

    session.dispose();
    session.receive(editorEvent({ event: "autosave", xml: "old file" }));
    expect(session.changes).toHaveLength(1);
  });

  test("uses the edited XML when a new appearance reconnects and preserves the read-only chrome", () => {
    const changes: string[] = [];
    const dark = createDiagramSession({
      token: "current",
      dark: true,
      readOnly: false,
      xml: "<mxfile/>",
      latestXml: () => "<mxfile>unsaved</mxfile>",
      takeTemplate: () => false,
      send: (data) => changes.push(data),
      onChange: () => {},
    });
    dark.receive(editorEvent({ event: "init" }));
    expect(changes).toEqual([JSON.stringify(["current", { action: "load", xml: "<mxfile>unsaved</mxfile>", autosave: true }])]);
    expect(dark.html).toContain("ui=dark&amp;spin=1&amp;libraries=1&amp;chrome=0&amp;nav=0&amp;layers=0");
    expect(openSession({ readOnly: true, dark: true }).html).toContain("ui=simple&amp;spin=1&amp;libraries=0&amp;chrome=1&amp;nav=1&amp;layers=1");
    expect(openSession().html).toContain("ui=kennedy&amp;spin=1&amp;libraries=1");
  });

  test("loads a blank diagram and opens the template picker once after it loads", () => {
    let tookTemplate = 0;
    const takeTemplate = () => ++tookTemplate === 1;
    const pending = new Set<() => void>();
    const schedule = (run: () => void, delay: number) => {
      expect(delay).toBe(500);
      pending.add(run);
      return () => { pending.delete(run); };
    };
    const abandoned = openSession({ xml: "", takeTemplate, schedule });
    abandoned.receive(editorEvent({ event: "init" }));
    abandoned.receive(editorEvent({ event: "load" }));
    abandoned.dispose();

    const blank = openSession({ xml: "", takeTemplate, schedule });
    blank.receive(editorEvent({ event: "init" }));
    expect(blank.actions[0]).toMatchObject({ action: "load", autosave: true });
    expect(JSON.stringify(blank.actions[0])).toContain("<mxGraphModel");
    blank.receive(editorEvent({ event: "load", error: "invalid" }));
    expect(blank.actions).toHaveLength(1);
    blank.receive(editorEvent({ event: "load" }));
    blank.receive(editorEvent({ event: "load" }));

    expect(pending.size).toBe(1);
    for (const run of pending) run();
    expect(blank.actions).toHaveLength(2);
    expect(blank.actions[1]).toEqual({ action: "template" });
    expect(abandoned.actions).toHaveLength(1);
    expect(tookTemplate).toBe(1);
    blank.dispose();
  });

  test("a disposed session does not send when focus or a queued callback arrives late", () => {
    const queued: Array<() => void> = [];
    let requested = 0;
    const session = openSession({
      xml: "",
      takeTemplate: () => ++requested === 1,
      schedule: (run) => { queued.push(run); return () => undefined; },
    });
    session.receive(editorEvent({ event: "init" }));
    session.receive(editorEvent({ event: "load" }));
    expect(queued).toHaveLength(1);
    session.dispose();
    session.focusFrame();
    queued[0]();
    expect(requested).toBe(0);
    expect(session.actions).toHaveLength(1);
  });
});
