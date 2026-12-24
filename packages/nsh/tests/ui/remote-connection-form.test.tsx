import { describe, expect, test, type App } from "nsh/test";

import { prefix, remoteConnectionFormStates, sampleUrl } from "../../src/ui/remote-connection-form.states";
import interactions from "../../units/remote-connection-form/interactions.json";
import reactDark from "../../units/remote-connection-form/react.dark.layout.json";
import reactLight from "../../units/remote-connection-form/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills, type ReferenceDump } from "../helpers/reference-a";

const selector = (id: string) => `id:${id}`;
const control = (name: string, part: string) => selector(`${prefix}-${name}-${part}`);
const showCase = (name: string) => openUnit(prefix, {}, { case: `${prefix}-${name}`, locale: "en" });

async function replay(app: App, steps: typeof interactions[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    else if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    else if ("type" in step && step.type) await app.type(selector(step.type), step.text);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
  }
}

describe("RemoteConnectionForm", () => {
  const reference = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", ReferenceDump>;
  for (const scheme of ["light", "dark"] as const) {
    test(`every state draws at React's height and fill (${scheme})`, async () => {
      const app = await openUnit(prefix, { colorScheme: scheme, height: reference[scheme].root.height });
      const ids = remoteConnectionFormStates.flatMap(({ id }) => [id, `${id}-frame`]);
      await app.waitFor(control("import-failed", "error"));
      for (const id of ids) {
        const expected = reference[scheme].nodes.find((node: ReferenceDump["nodes"][number]) => node.testID === id);
        expect(expected).toBeDefined();
        expect(app.layout(selector(id))?.width).toBe(expected?.bounds.width);
      }
      expectHeightsAndFills(app, reference[scheme], ids);
      for (const { id } of remoteConnectionFormStates) expect(app.count(selector(id))).toBe(1);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(prefix, { height: reactLight.root.height });
    await app.waitFor(control("import-failed", "error"));
    const texts = app.texts();
    const referenceText = reactLight.nodes.filter((node: { text: string | null }) => node.text);
    expect(referenceText.length).toBeGreaterThan(0);
    for (const node of referenceText) expect(texts).toContain(node.text);
  });

  for (const scenario of interactions) {
    const name = scenario.from.slice(prefix.length + 1);
    const count = (app: App, action: string) => probeCount(app, `${scenario.from}:${action}`);
    test(scenario.id, async () => {
      const app = await showCase(name);
      await replay(app, scenario.steps);
      switch (scenario.id.slice(prefix.length + 1)) {
        case "address-keyboard-test":
          expect(app.value(control(name, "url"))).toBe(sampleUrl);
          expect(count(app, `probe:${sampleUrl}`)).toBe(1);
          expect(count(app, "save")).toBe(0);
          expect(app.texts()).toContain("Connected successfully (37ms)");
          break;
        case "hover-test": {
          const dump: ReferenceDump = reference.light;
          const expected = dump.nodes.find(({ testID }) => testID === `${scenario.from}-test`);
          expectReactBox({ id: `${scenario.from}-test`, hover: app.viewStyle(control(name, "test"))?.backgroundColor ?? null }, {
            id: `${scenario.from}-test`, hover: expected?.states?.hover?.background,
          });
          break;
        }
        case "connect-save":
          for (const event of ["probe", "save", "selected:office:Office updated", "connect", "restart"]) {
            expect(count(app, event)).toBe(1);
          }
          break;
        case "edit-after-failure":
          expect(app.count(control(name, "status"))).toBe(0);
          expect(app.enabled(control(name, "connect"))).toBe(true);
          break;
        case "picker-add-back":
          expect(app.count(control(name, "url"))).toBe(0);
          expect(count(app, "back")).toBe(0);
          break;
        case "picker-select":
          expect(count(app, "selected:office:Office")).toBe(1);
          expect(count(app, "save")).toBe(1);
          expect(count(app, "restart")).toBe(1);
          break;
        case "picker-invalid-import":
          expect(app.texts()).toContain("Invalid OpenChamber connection link.");
          expect(count(app, "import")).toBe(0);
          break;
        case "header-confirmation":
          expect(app.texts().join("\n")).toContain("X-Example: ••••••");
          expect(app.texts().join("\n")).not.toContain("X-Example: sample");
          expect(app.accessibility(control(name, "confirm-decline"))?.name).toBe("Cancel");
          expect(app.accessibility(control(name, "confirm-action"))?.name).toBe("Connect");
          expect(count(app, "import")).toBe(0);
          break;
        case "header-confirmation-escape":
        case "header-confirmation-cancel":
          await app.waitFor(control(name, "confirm-popup"), { state: "gone" });
          expect(count(app, "import")).toBe(0);
          expect(app.enabled(control(name, "import"))).toBe(true);
          break;
        case "header-confirmation-accept":
          await app.waitFor(control(name, "confirm-popup"), { state: "gone" });
          expect(count(app, "import")).toBe(1);
          expect(count(app, "save")).toBe(1);
          expect(count(app, "restart")).toBe(1);
          break;
        case "import-submit":
          expect(count(app, "import")).toBe(1);
          expect(count(app, "save")).toBe(1);
          expect(count(app, "restart")).toBe(1);
          expect(app.count(control(name, "confirm-popup"))).toBe(0);
          break;
        case "recover-different-server":
          expect(count(app, "back")).toBe(1);
          expect(count(app, "local")).toBe(0);
          break;
        case "recover-local":
          expect(count(app, "back")).toBe(0);
          expect(count(app, "local")).toBe(1);
          break;
        case "persistence-unavailable":
          expect(app.texts()).toContain("Failed to save connection");
          expect(count(app, "connect")).toBe(0);
          expect(count(app, "restart")).toBe(0);
          expect(count(app, "redeem")).toBe(0);
          break;
      }
    });
  }

  test("blocked and busy controls do not dispatch a press", async () => {
    for (const [name, parts] of [
      ["empty", ["test", "connect"]],
      ["testing", ["test", "connect"]],
      ["wrong-service", ["connect"]],
      ["import-blank", ["import"]],
      ["import-testing", ["import"]],
    ] as const) {
      const app = await showCase(name);
      for (const part of parts) {
        expect(app.accessibility(control(name, part))?.disabled).toBe(true);
        await expect(app.press(control(name, part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      }
      for (const action of ["probe", "save", "connect", "import", "restart"]) {
        expect(probeCount(app, `${prefix}-${name}:${action}`)).toBe(0);
      }
    }
  });

  test("the recovery actions call the right handler once", async () => {
    const app = await showCase("wrong-service");
    await app.press(control("wrong-service", "back"));
    expect(probeCount(app, `${prefix}-wrong-service:back`)).toBe(1);
    await app.press(control("wrong-service", "choose"));
    expect(probeCount(app, `${prefix}-wrong-service:back`)).toBe(2);
    await app.press(control("wrong-service", "local"));
    expect(probeCount(app, `${prefix}-wrong-service:local`)).toBe(1);
    const recovery = await showCase("incompatible");
    expect(recovery.count(control("incompatible", "local"))).toBe(0);
  });

  test("picker loading leaves the Add and Import controls available without displaying stale saved hosts", async () => {
    const app = await showCase("picker-loading");
    expect(app.count(control("picker-loading", "empty"))).toBe(1);
    expect(app.count(control("picker-loading", "host-office"))).toBe(0);
    expect(app.enabled(control("picker-loading", "open-add"))).toBe(true);
    expect(app.enabled(control("picker-loading", "open-import"))).toBe(true);
  });

  test("buttons and editable fields expose their names", async () => {
    async function names(name: string, buttons: Record<string, string>, fields: string[] = []) {
      const app = await showCase(name);
      for (const [part, label] of Object.entries(buttons)) {
        const id = control(name, part);
        await app.waitFor(id);
        expect(app.accessibility(id)?.role).toBe("button");
        expect(app.accessibility(id)?.name).toBe(label);
      }
      for (const label of fields) {
        const field = app.accessibility(`label:${label}`);
        expect(field?.name).toBe(label);
        expect(field?.role ?? "textbox").toBe("textbox");
      }
    }
    await names("wrong-service", {
      back: "Back", test: "Test Connection", connect: "Connect & Restart",
      choose: "Choose Different Server", local: "Use Local Instead",
    }, ["Server Address", "Name (optional)"]);
    await names("picker", { "host-office": "Office", "open-add": "Add server", "open-import": "Import link" });
    await names("import-blank", { import: "Import link", back: "Back" }, ["openchamber://connect?..."]);
    const busy = await showCase("testing");
    expect(busy.accessibility("label:Server Address")?.disabled).toBe(true);
    expect(busy.accessibility("label:Name (optional)")?.disabled).toBe(true);
    expect(busy.accessibility(control("testing", "test"))?.name).toBe("Testing…");
  });

  test("redeems the validated link after saving its origin and skips restart", async () => {
    const app = await showCase("empty");
    await app.type(control("empty", "url"), `${sampleUrl}/connect?t=sample`);
    await app.press(control("empty", "connect"));
    for (const event of [`probe:${sampleUrl}`, `selected:office:${sampleUrl}`, "connect", "redeem"]) {
      expect(probeCount(app, `${prefix}-empty:${event}`)).toBe(1);
    }
    expect(probeCount(app, `${prefix}-empty:restart`)).toBe(0);
  });
});
