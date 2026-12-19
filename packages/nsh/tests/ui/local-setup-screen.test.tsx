import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { literal } from "../helpers/selector";

import { DEMO_SELECTED_PATH, localSetupScreenStates } from "../../src/ui/local-setup-screen.states";
import interactions from "../../units/local-setup-screen/interactions.json";
import reactDark from "../../units/local-setup-screen/react.dark.layout.json";
import reactLight from "../../units/local-setup-screen/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "local-setup-screen";
const BASE = `${UNIT}-base`;
const WIN = `${UNIT}-windows`;
const pathLabel = "/Users/you/.opencode/bin/opencode";
const checkLabel = "I've completed installation, check and continue";
const notReady = "OpenCode CLI is not ready yet. Please confirm installation is complete and try again.";
const install = "curl -fsSL https://opencode.ai/v2/install | bash";
const installWindows = "npm install -g @opencode/cli";
const id = (state: string, part: string) => `id:${state}-${part}`;
const openState = (state = BASE) => openUnit(UNIT, { clock: {} }, { state });

type Step = { press?: string; hover?: string; key?: string; type?: string; text?: string; waitFor?: string };

describe("LocalSetupScreen", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`fixture states have their React height, fill and text, ${scheme}`, async () => {
      for (const state of localSetupScreenStates) {
        using app = await openUnit(UNIT, { colorScheme: scheme, clock: {} }, { state: state.id });
        await app.waitFor(`id:${state.id}`);
        expect(app.layout(`id:${state.id}`)?.height).toBe(state.height);
        const nodes = react.nodes.filter((node: { testID: string | null }) =>
          node.testID === state.id || node.testID?.startsWith(`${state.id}-`));
        if (state.id === BASE) {
          expect(nodes.some((node: { testID?: string | null; text?: string | null }) => node.testID === `${BASE}-title` && Boolean(node.text))).toBe(true);
        }
        const text = app.texts().join("");
        for (const node of nodes) {
          const target = `id:${node.testID}`;
          if (node.testID === state.id || node.testID === `${state.id}-frame` || node.testID === `${state.id}-check`) {
            expectReactBox({ id: node?.testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
              id: node?.testID, height: node.bounds.height, fill: node.background,
            });
          }
          if (node.text) expect(text).toContain(node.text);
        }
      }
    });
  }

  for (const flow of interactions) {
    test(flow.id, async () => {
      using app = await openState(flow.from);
      await app.waitFor(`id:${flow.from}`);
      const steps: readonly Step[] = flow.steps;
      for (const step of steps) {
        if (step.press) await app.press(`id:${step.press}`);
        else if (step.hover) await app.hover(`id:${step.hover}`);
        else if (step.key) await app.keyboard.press(step.key.toLowerCase());
        else if (step.type && step.text) await app.type(`id:${step.type}`, step.text);
        else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const calledOnce = (action: string) => app.waitUntil(() => probeCount(app, `${flow.from}:${action}`) === 1);
      switch (flow.id) {
        case `${UNIT}-back-keyboard`:
          await calledOnce("back");
          break;
        case `${UNIT}-copy-command`:
        case `${UNIT}-copy-windows-command`:
          await calledOnce(`copy:${flow.from === WIN ? installWindows : install}`);
          await app.wait(2000);
          await app.waitFor(id(flow.from, "copy"));
          expect(app.count(id(flow.from, "copied"))).toBe(0);
          break;
        case `${UNIT}-guide-link`:
          await calledOnce("docs:https://opencode.ai/download");
          break;
        case `${UNIT}-check-failed`:
          await calledOnce("check");
          expect(app.texts()).toContain(notReady);
          expect(probeCount(app, `${flow.from}:continue`)).toBe(0);
          break;
        case `${UNIT}-check-ready`:
          await calledOnce("check");
          await calledOnce("continue");
          expect(app.count(id(flow.from, "error"))).toBe(0);
          break;
        case `${UNIT}-check-started`:
          await calledOnce("check");
          expect(app.accessibility(id(flow.from, "check"))).toMatchObject({ name: "Checking…", disabled: true });
          await expect(app.press(id(flow.from, "check"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `${flow.from}:check`)).toBe(1);
          break;
        case `${UNIT}-connect-remote`:
          await calledOnce("remote");
          break;
        case `${UNIT}-browse-picked`:
          await calledOnce("browse");
          expect(app.value(id(flow.from, "path"))).toBe(DEMO_SELECTED_PATH.trim());
          break;
        case `${UNIT}-manual-path`:
          await calledOnce("save:/usr/local/bin/opencode");
          await calledOnce("reload");
          expect(probeCount(app, `${flow.from}:restart`)).toBe(0);
          break;
        case `${UNIT}-desktop-apply`:
          await calledOnce("save:");
          await calledOnce("restart");
          expect(probeCount(app, `${flow.from}:reload`)).toBe(0);
          await app.wait(1000);
          expect(app.enabled(id(flow.from, "apply"))).toBe(true);
          break;
        case `${UNIT}-cancel-rtl-picker`:
          await calledOnce("browse");
          expect(app.value(id(flow.from, "path"))).toBe("");
          expect(app.texts()).toContain("إعداد OpenCode");
          break;
        case `${UNIT}-check-recovered`:
          expect(probeCount(app, `${flow.from}:check`)).toBe(2);
          await calledOnce("continue");
          expect(app.count(id(flow.from, "error"))).toBe(0);
          expect(app.enabled(id(flow.from, "check"))).toBe(true);
          break;
        default:
          throw new Error(`No outcome asserted for ${flow.id}`);
      }
    });
  }

  test("each control has its accessible name, role and disabled state", async () => {
    using app = await openState();
    for (const [part, role, name, disabled] of [
      ["back", "button", "Back", false],
      ["copy", "button", "Copy to clipboard", false],
      ["docs", "link", "Installation guide", false],
      ["check", "button", checkLabel, false],
      ["browse", "button", "Browse", true],
      ["apply", "button", "Apply", false],
    ] as const) {
      expect(app.accessibility(id(BASE, part))).toMatchObject({ role, name, disabled });
    }
    const field = app.accessibility(`${id(BASE, "path")} >> label:${literal(pathLabel)}`);
    expect(field).toMatchObject({ name: pathLabel, disabled: false });
    if (field?.role) expect(field.role).toBe("textbox");
    await expect(app.press(id(BASE, "browse"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${BASE}:browse`)).toBe(0);

    const state = `${UNIT}-recovery`;
    using recovery = await openState(state);
    expect(recovery.accessibility(id(state, "remote"))).toMatchObject({ role: "button", name: "Connect to Remote Server →" });
    const noAction = `${UNIT}-recovery-no-action`;
    using withoutAction = await openState(noAction);
    expect(withoutAction.count(id(noAction, "remote"))).toBe(0);
  });

  test("pending operations guard their controls, and the administrator's path wins", async () => {
    const checking = `${UNIT}-checking`;
    using pending = await openState(checking);
    expect(pending.accessibility(id(checking, "check"))).toMatchObject({ role: "button", name: "Checking…", disabled: true });
    await expect(pending.press(id(checking, "check"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(pending, `${checking}:check`)).toBe(0);

    const applying = `${UNIT}-applying`;
    using saving = await openState(applying);
    for (const part of ["browse", "apply"]) {
      expect(saving.enabled(id(applying, part))).toBe(false);
      await expect(saving.press(id(applying, part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    await expect(saving.type(id(applying, "path"), "x")).rejects.toThrow("not editable");
    expect(saving.value(id(applying, "path"))).toBe("/usr/local/bin/opencode");
    expect(probeCount(saving, `${applying}:browse`)).toBe(0);
    expect(probeCount(saving, `${applying}:save:/usr/local/bin/opencode`)).toBe(0);

    const pinned = `${UNIT}-pinned`;
    using policy = await openState(pinned);
    expect(policy.value(id(pinned, "path"))).toBe("/opt/organization/managed-tools/opencode/releases/current/bin/opencode");
    await expect(policy.type(id(pinned, "path"), "x")).rejects.toThrow("not editable");
    expect(policy.count(id(pinned, "browse"))).toBe(0);
    expect(policy.count(id(pinned, "apply"))).toBe(0);
  });

  test("offline checks and denied clipboard writes stay on the setup screen", async () => {
    const narrow = `${UNIT}-narrow`;
    using offline = await openState(narrow);
    await offline.press(id(narrow, "check"));
    await offline.waitFor(id(narrow, "error"));
    expect(offline.texts()).toContain(notReady);
    expect(probeCount(offline, `${narrow}:continue`)).toBe(0);

    const unknown = `${UNIT}-unknown`;
    using denied = await openState(unknown);
    await denied.press(id(unknown, "copy"));
    await denied.waitUntil(() => probeCount(denied, `${unknown}:copy:${install}`) === 1);
    expect(denied.count(id(unknown, "copied"))).toBe(0);
    expect(denied.count(id(unknown, "copy"))).toBe(1);
  });

  test("the install hint only appears after thirty seconds", async () => {
    for (const [state, lines] of [[BASE, 3], [WIN, 1]] as const) {
      using app = await openState(state);
      expect(app.count(id(state, "hint"))).toBe(0);
      await app.wait(29_000);
      expect(app.count(id(state, "hint"))).toBe(0);
      await app.wait(1000);
      await app.waitFor(id(state, "hint"));
      const text = app.texts().join("\n");
      expect(text.includes("If detection fails, set a native path")).toBe(lines === 1);
      expect(text.includes("Or set OPENCODE_BINARY")).toBe(lines === 3);
    }
  });
});
