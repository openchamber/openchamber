import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import {
  openChamberToolsSettingsStates,
  TOOLS_SETTINGS_ORGANIZATION,
  TOOLS_SETTINGS_UI_STATE,
} from "../../src/ui/open-chamber-tools-settings.states";
import reactDark from "../../units/open-chamber-tools-settings/react.dark.layout.json";
import reactLight from "../../units/open-chamber-tools-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...openChamberToolsSettingsStates];
const [base] = states;
const id = base.id;

const TOOLS = [
  { item: "agent-control-tool", checked: TOOLS_SETTINGS_UI_STATE.agentControlToolEnabled, label: "settings.openchamber.tools.field.agentControlToolAria" },
  { item: "agent-workflow-tool", checked: TOOLS_SETTINGS_UI_STATE.agentWorkflowToolEnabled, label: "settings.openchamber.tools.field.agentWorkflowToolAria" },
  { item: "lead-auto-compact", checked: TOOLS_SETTINGS_UI_STATE.leadsAutoCompact, label: "settings.openchamber.tools.field.leadCompactionAria" },
  { item: "agent-schedule-tool", checked: TOOLS_SETTINGS_UI_STATE.agentScheduleToolEnabled, label: "settings.openchamber.tools.field.agentScheduleToolAria" },
  { item: "agent-web-tool", checked: TOOLS_SETTINGS_UI_STATE.agentWebToolEnabled, label: "settings.openchamber.tools.field.agentWebToolAria" },
  { item: "agent-terminal-tool", checked: TOOLS_SETTINGS_UI_STATE.agentTerminalToolEnabled, label: "settings.openchamber.tools.field.agentTerminalTool" },
  { item: "agent-actions-tool", checked: TOOLS_SETTINGS_UI_STATE.agentActionsToolEnabled, label: "settings.openchamber.tools.field.agentActionsTool" },
  { item: "agent-render-tool", checked: TOOLS_SETTINGS_UI_STATE.agentRenderToolEnabled, label: "settings.openchamber.tools.field.agentRenderToolAria" },
  { item: "agent-image-tool", checked: TOOLS_SETTINGS_UI_STATE.agentImageToolEnabled, label: "settings.openchamber.tools.field.agentImageToolAria" },
  { item: "agent-secret-tool", checked: TOOLS_SETTINGS_UI_STATE.agentSecretToolEnabled, label: "settings.openchamber.tools.field.agentSecretToolAria" },
  { item: "agent-notify-tool", checked: TOOLS_SETTINGS_UI_STATE.agentNotifyToolEnabled, label: "settings.openchamber.tools.field.agentNotifyToolAria" },
  { item: "agent-memory-tool", checked: TOOLS_SETTINGS_UI_STATE.agentMemoryToolEnabled, label: "settings.openchamber.tools.field.agentMemoryToolAria" },
  { item: "agent-knowledge-tool", checked: TOOLS_SETTINGS_UI_STATE.agentKnowledgeToolEnabled, label: "settings.openchamber.tools.field.agentKnowledgeToolAria" },
  { item: "agent-usage-tool", checked: TOOLS_SETTINGS_UI_STATE.agentUsageToolEnabled, label: "settings.openchamber.tools.field.agentUsageToolAria" },
] as const;

type Bounds = { x: number; y: number; width: number; height: number };

const SUMMARY_LINE = 18;
const ROW_WITHOUT_SUMMARY = 36;
const OPTION_GAP = 8;
const OPTIONS = new Map<string, string>([
  ["agent-workflow-tool", "agent-workflow-auto-approve"],
  ["agent-web-tool", "browser-provider"],
  ["agent-image-tool", "agent-image-model"],
  ["agent-memory-tool", "agent-memory-dreaming"],
]);

function summaryHeight(boundsOf: (target: string) => Bounds | undefined) {
  const bounds = (target: string) => {
    const found = boundsOf(target);
    if (!found) throw new Error(`${target} has no box`);
    return found;
  };
  const rows = states.flatMap((state) => TOOLS.map(({ item }) => {
    const row = bounds(`${state.id}-${item}`);
    const option = OPTIONS.get(item);
    const height = row.height - ROW_WITHOUT_SUMMARY - (option ? OPTION_GAP + bounds(`${state.id}-${option}`).height : 0);
    const lines = Math.round(height / SUMMARY_LINE);
    expect({ row: `${state.id}-${item}`, height, wholeLines: lines > 0 && Math.abs(height - lines * SUMMARY_LINE) < 1 })
      .toEqual({ row: `${state.id}-${item}`, height, wholeLines: true });
    return { row, height: lines * SUMMARY_LINE };
  }));
  return (target: string) => {
    const box = bounds(target);
    return rows.filter(({ row }) => row.y > box.y - 1 && row.y + row.height < box.y + box.height + 1)
      .reduce((sum, { height }) => sum + height, 0);
  };
}

const inNsh = (testID: string) => testID.endsWith("-info") ? `${testID}-trigger` : testID;

describe("OpenChamberToolsSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("open-chamber-tools-settings", { colorScheme: scheme });
      const nshSummaries = summaryHeight((target) => app.layout(`id:${target}`) ?? undefined);
      const reactSummaries = summaryHeight((target) => react.nodes.find(({ testID }) => testID === target)?.bounds);
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith("open-chamber-tools-settings-")) continue;
        const target = inNsh(node.testID);
        const height = app.layout(`id:${target}`)?.height;
        const nested = node.testID.endsWith("-info") ? 0 : nshSummaries(node.testID);
        expectReactBox({ id: node.testID, height: height === undefined ? undefined : height - nested, fill: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height - reactSummaries(node.testID), fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    expectReactTexts(app, reactLight.nodes);
  });

  test("every tool is a switch named by its label, checked as the store says", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    for (const tool of TOOLS) {
      const node = app.accessibility(`id:${id}-${tool.item}-switch`);
      expect({ item: tool.item, role: node?.role, name: node?.name, checked: node?.checked, disabled: node?.disabled }).toEqual({
        item: tool.item, role: "switch", name: t(tool.label), checked: String(tool.checked), disabled: false,
      });
    }
  });

  test("each state loads the guest catalog once on mount", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    for (const state of states) expect(probeCount(app, `${state.id}:loadGuestCatalog`)).toBe(1);
  });

  test("turning the web tool off hides its browser provider, turning it on shows it again", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    expect(app.shows(`id:${id}-browser-provider`)).toBe(true);
    await app.press(`id:${id}-agent-web-tool-switch`);
    await app.waitFor(`id:${id}-browser-provider`, { state: "gone" });
    expect(app.accessibility(`id:${id}-agent-web-tool-switch`)?.checked).toBe("false");
    expect(app.count(`id:${states[1].id}-browser-provider`)).toBe(0);
    await app.press(`id:${id}-agent-web-tool-switch`);
    await app.waitFor(`id:${id}-browser-provider`);
    expect(app.accessibility(`id:${id}-agent-web-tool-switch`)?.checked).toBe("true");
  });

  test("the browser provider select is disabled with only the built-in browser, named by its label", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    const node = app.accessibility(`id:${id}-browser-provider-select`);
    expect({ role: node?.role, name: node?.name, disabled: node?.disabled }).toEqual({
      role: "combobox", name: t("settings.openchamber.tools.browserProvider.aria"), disabled: true,
    });
    expect(app.texts()).toContain(t("settings.openchamber.tools.browserProvider.option.builtin"));
    expect(app.count(`id:${id}-agent-browser-logins`)).toBe(0);
  });

  test("the image model select shows the chosen model's name once the models load", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    await app.waitUntil(() => app.texts().includes("GPT Image 2"));
    const node = app.accessibility(`id:${id}-agent-image-model-select`);
    expect({ role: node?.role, name: node?.name, disabled: node?.disabled }).toEqual({
      role: "combobox", name: t("settings.openchamber.tools.imageModel.aria"), disabled: false,
    });
  });

  test("turning the image tool off hides the model picker", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    await app.press(`id:${id}-agent-image-tool-switch`);
    await app.waitFor(`id:${id}-agent-image-model`, { state: "gone" });
  });

  test("a managed auto-approve says who manages it and keeps the switch enabled", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    expect(app.texts()).toContain(t("settings.enterprise.managedBy", { organization: TOOLS_SETTINGS_ORGANIZATION }));
    expect(app.shows(`id:${id}-agent-workflow-auto-approve`)).toBe(true);
    expect(app.accessibility(`id:${id}-agent-workflow-tool-switch`)?.disabled).toBe(false);
  });

  test("the dreaming label toggles its checkbox", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    expect(app.accessibility(`id:${id}-agent-memory-dreaming-checkbox`)?.checked).toBe("true");
    expect(app.accessibility(`id:${id}-agent-memory-dreaming-checkbox`)?.name).toBe(t("settings.openchamber.tools.dreaming.aria"));
    const label = app.accessibility(`id:${id}-agent-memory-dreaming-label`);
    expect({ role: label?.role, name: label?.name }).toEqual({ role: "button", name: t("settings.openchamber.tools.dreaming.label") });
    await app.press(`id:${id}-agent-memory-dreaming-label`);
    await app.waitUntil(() => app.accessibility(`id:${id}-agent-memory-dreaming-checkbox`)?.checked === "false");
    await app.press(`id:${id}-agent-memory-dreaming-checkbox`);
    await app.waitUntil(() => app.accessibility(`id:${id}-agent-memory-dreaming-checkbox`)?.checked === "true");
  });

  test("turning memory on refreshes it once, turning it off does not", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    await app.press(`id:${id}-agent-memory-tool-switch`);
    await app.waitFor(`id:${id}-agent-memory-dreaming`, { state: "gone" });
    await app.press(`id:${id}-agent-memory-tool-switch`);
    await app.waitFor(`id:${id}-agent-memory-dreaming`);
    await app.waitUntil(() => probeCount(app, `${id}:refreshAgentMemory`) === 1);
    expect(probeCount(app, `${id}:refreshAgentMemory`)).toBe(1);
    expect(probeCount(app, `${states[1].id}:refreshAgentMemory`)).toBe(0);
  });

  test("right to left puts the switch before the title", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    const rtl = states[2].id;
    const row = app.layout(`id:${rtl}-agent-control-tool`);
    const toggle = app.layout(`id:${rtl}-agent-control-tool-switch`);
    expect(row && toggle ? toggle.x - row.x < row.width / 2 : false).toBe(true);
    const ltrRow = app.layout(`id:${id}-agent-control-tool`);
    const ltrToggle = app.layout(`id:${id}-agent-control-tool-switch`);
    expect(ltrRow && ltrToggle ? ltrToggle.x - ltrRow.x > ltrRow.width / 2 : false).toBe(true);
  });

  test("keeps every approval option inside its box", async () => {
    const app = await openUnit("open-chamber-tools-settings");
    for (const state of states) {
      const group = `${state.id}-agent-workflow-auto-approve-chips`;
      const box = app.layout(`id:${group}`);
      if (!box) throw new Error(`${group} has no box`);
      for (const value of ["ask", "leads", "all"]) {
        const chip = app.layout(`id:${group}-chip-${value}`);
        if (!chip) throw new Error(`${group}-chip-${value} has no box`);
        expect(chip.x).toBeGreaterThanOrEqual(box.x);
        expect(chip.x + chip.width).toBeLessThanOrEqual(box.x + box.width);
      }
    }
  });
});
