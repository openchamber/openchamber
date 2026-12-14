import type { App } from "nsh/test";
import { childOf, parseJson, type JsonValue } from "./nsh-geometry";
import type { ResetAction } from "./nsh-types";

export interface LeftoverHost {
  app: App;
  shown: (selector: string) => boolean;
  pause: (ms: number) => Promise<void>;
  expected: string[];
  keepPanel: boolean;
}

const PANEL = "id:context-panel";
const PANEL_OPEN = "id:context-panel-resize";
const PANEL_CLOSE = "id:context-panel-close";
const FILES_MODE = "id:context-panel-tree";
const FILES_RAIL = "id:shell-rail-surface-editor";
const COLLAPSE_LABELS = ["label:Collapse panel", "label:طي اللوحة"];
const UNSAVED_LABELS = ["Unsaved changes", "تغييرات غير محفوظة"];

export const MAX_TAB_CLOSES = 20;
export const MAX_PANEL_CLOSES = 4;

const tabSelector = (id: string): string => `id:context-panel-tabs-${id}`;

const unreachable = new WeakMap<App, Set<string>>();

export class UnsavedDialog extends Error {}

export const ensureNoUnsavedDialog = (shown: (selector: string) => boolean): void => {
  const open = UNSAVED_LABELS.find((label) => shown(`role:dialog[${label}]`));
  if (open) throw new UnsavedDialog(`an unsaved-changes dialog is open ("${open}"); it offers only Save and Discard, so the reset presses neither`);
};

const itemsOf = (value: JsonValue | undefined): JsonValue[] => (Array.isArray(value) ? value : []);

export const fileTabIds = (app: App): string[] => {
  const raw = Object.entries(app.storage()).find(([key]) => key === "ui-store")?.[1];
  const panels = childOf(childOf(raw === undefined ? undefined : parseJson(raw), "state"), "contextPanelByDirectory");
  if (!(panels instanceof Object) || Array.isArray(panels)) return [];
  const tabs = Object.values(panels).flatMap((panel) => itemsOf(childOf(panel, "tabs")));
  return tabs.filter((tab) => childOf(tab, "mode") === "file" && childOf(tab, "targetPath")).map((tab) => String(childOf(tab, "id")));
};

const insidePanel = (app: App, selector: string): boolean => {
  const panel = app.layout(PANEL);
  const box = app.layout(selector);
  if (!panel || !box) return false;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  return x >= panel.x && x <= panel.x + panel.width && y >= panel.y && y <= panel.y + panel.height;
};

export const closeLeftovers = async (host: LeftoverHost, actions: ResetAction[]): Promise<void> => {
  const { app, shown, pause } = host;
  const panelOpen = (): boolean => shown(PANEL_OPEN);
  const press = async (selector: string, reason: string): Promise<void> => {
    await app.press(selector);
    actions.push({ action: "press", target: selector, reason });
    await pause(400);
    ensureNoUnsavedDialog(shown);
  };
  const skip = unreachable.get(app) ?? new Set<string>();
  unreachable.set(app, skip);
  const stored = (): string[] => fileTabIds(app).filter((id) => !skip.has(id));
  const leftover = stored();
  if (!panelOpen() && leftover.length === 0) return;
  if (host.keepPanel || (panelOpen() && host.expected.some((selector) => insidePanel(app, selector)))) return;

  const collapse = COLLAPSE_LABELS.find((label) => panelOpen() && shown(label));
  if (collapse) await press(collapse, "leftover: context panel left expanded");

  const visibleTab = (): string | null => leftover.find((id) => !skip.has(id) && shown(tabSelector(id))) ?? null;
  if (leftover.length > 0 && visibleTab() === null && !(panelOpen() && shown(FILES_MODE)) && shown(FILES_RAIL)) {
    await press(FILES_RAIL, "leftover: opened Files to close its tabs");
  }
  for (let closes = 0; closes < MAX_TAB_CLOSES; closes += 1) {
    const id = visibleTab();
    if (id === null) break;
    skip.add(id);
    const tab = tabSelector(id);
    if (UNSAVED_LABELS.some((label) => shown(`${tab} >> label:${label}`))) {
      actions.push({ action: "leave", target: tab, reason: "leftover: file tab with unsaved changes left open" });
      continue;
    }
    await app.hover(tab);
    await pause(200);
    await press(`${tab}-close`, "leftover: file tab left open");
    if (shown(tab)) actions.push({ action: "leave", target: tab, reason: "leftover: file tab did not close" });
    else skip.delete(id);
  }
  const unseen = leftover.filter((id) => !skip.has(id) && stored().includes(id) && !shown(tabSelector(id)));
  for (const id of unseen) skip.add(id);

  for (let closes = 0; closes < MAX_PANEL_CLOSES && panelOpen() && shown(PANEL_CLOSE); closes += 1) {
    await press(PANEL_CLOSE, "leftover: context panel left open");
  }
};
