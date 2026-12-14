import type { AccessibilityNode, App, ViewLayout } from "nsh/test";
import { describeSource, dragByOf, evalExpr, layoutCheckOnce, lookupIn, measureSteady, readBox, readStore, storeCheckOnce, type GeometryCheck, type GeometryHost } from "./nsh-geometry";
import { closeLeftovers, ensureNoUnsavedDialog, type LeftoverHost } from "./nsh-leftovers";
import { checkAttr, checkedOutcome, fromGeometry, outcomeReason, readAssertsBefore } from "./nsh-asserts";
import type { Assert, ResetAction, TextMatch, TextMode, TextRule, AssertKind, BaselineResult, BaselineTarget, BeforeAssert, CheckTarget, Checked, CheckpointOp, CheckpointResult, ConversationSearch, DropPlace, Evidence, ExpectState, ExpectationRead, GeometryRead, LayoutCheckOp, Op, Outcome, Plan, Result, RunOptions, StatusSource, StoreCheckOp, Target, TeardownFailure, TeardownResult, TeardownStepResult, Viewport } from "./nsh-types";

export type { ResetAction, TextMatch, TextMode, TextRule, By, Target, DropPlace, MeasureOp, ReadOp, LayoutCheckOp, StoreCheckOp, Op, ExpectState, CheckpointOp, AssertKind, Assert, TeardownStep, BaselineTarget, BaselineCheck, Plan, Result, RunOptions } from "./nsh-types";

// Set by runPlans: the driver's focus markers interleave with the app's chat-focus trace in nsh.log.
let focusTrace = false;
let clickPath: "press" | "paste" | null = null;
const drvTrace = (tag: string, data: Record<string, unknown> = {}): void => {
  if (focusTrace) console.log(`[trace] drv-${tag} ${JSON.stringify({ ...data, t: Date.now() })}`);
};

export const MARKER = "ACTIONS-ROW ";

const STEP_WAIT_MS = 8000;
const ASSERT_WAIT_MS = 4000;
const CHECKPOINT_WAIT_MS = 4000;
const DEFAULT_VIEWPORT: Viewport = { width: 1454, height: 841 };

const noPlaceholderSelector = (value: string): never => {
  throw new Error(`no nsh selector names an input by its placeholder (${value}); the plan compiler marks such rows not drivable on NSH`);
};

const substringPattern = (target: Target): string => {
  if (!target.text) throw new Error(`text "${target.value}" has no match rule: the plan compiler attaches one to every text target`);
  return target.text.rust;
};

export const selectorFor = (target: Target, mode: TextMode = target.match === "substring" ? "substring" : "exact"): string => {
  const self = target.by === "aria-label" ? `label:${target.value}`
    : target.by === "role" ? `role:${target.role ?? ""}[${target.value}]`
    : target.by === "testid" ? `id:${target.value}`
    : target.by === "placeholder" ? noPlaceholderSelector(target.value)
    : mode === "substring" ? `text:/${substringPattern(target)}/`
    : `text:${target.value}`;
  if (target.scope && !target.scopeTarget) throw new Error(`scope "${target.scope}" was not compiled`);
  const withScope = target.scopeTarget ? `${selectorFor(target.scopeTarget)} >> ${self}` : self;
  return target.nth !== null ? `${withScope} >> nth=${target.nth}` : withScope;
};

const describe = (target: Target | null): string => (target ? selectorFor(target) : "(none)");

const NSH_KEY_NAMES = new Map([["arrowup", "up"], ["arrowdown", "down"], ["arrowleft", "left"], ["arrowright", "right"], ["meta", "mod"]]);

export const keysFor = (keys: string): string => keys
  .split("+")
  .map((part) => NSH_KEY_NAMES.get(part) ?? part)
  .join("+");

const truncate = (texts: string[]): string[] => texts.slice(0, 60).map((text) => text.slice(0, 160));

const shown = (app: App, selector: string): boolean => {
  if (!app.shows(selector)) return false;
  const layout = app.layout(selector);
  if (layout === null || layout.hidden || layout.width <= 0 || layout.height <= 0) return false;
  // A view painted transparent is not shown: hover controls keep their layout at opacity 0 until the
  // pointer reveals them. React's probe already reads transparency this way; read it here too. A
  // selector the style reader cannot resolve falls back to the layout above.
  try {
    const style = app.viewStyle(selector);
    if (style && style.effectiveOpacity <= 0) return false;
  } catch {
    // Keep the layout answer.
  }
  return true;
};

const PAUSE_SLICE_MS = 100;
const ROW_STOP_GRACE_MS = 10000;

export interface RowToken {
  cancelled: boolean;
}

export class RowCancelled extends Error {}

export class NotDrivableHere extends Error {}

export interface DragPoint {
  x: number;
  y: number;
}

const centerOf = (layout: ViewLayout): DragPoint => ({ x: layout.x + layout.width / 2, y: layout.y + layout.height / 2 });

const dropPoint = (layout: ViewLayout, place: DropPlace): DragPoint => ({
  x: layout.x + layout.width / 2,
  y: place === "before" ? layout.y + Math.min(4, layout.height / 4) : place === "after" ? layout.y + layout.height - Math.min(4, layout.height / 4) : layout.y + layout.height / 2,
});

/** The text input a click on `selector` lands in: the one inside it (a composer's
 * wrapper), else what it names. */
export const inputFieldOf = (app: App, selector: string): string => {
  const inner = `${selector} >> role:textbox`;
  return app.count(inner) === 1 ? inner : selector;
};

export const pressOrFocusInput = async (app: App, selector: string): Promise<void> => {
  try {
    await app.press(selector);
    clickPath = "press";
  } catch (error) {
    if (!/no pressable view/.test(String(error))) throw error;
    // A text input takes no press, but the user's click still goes down on it: a
    // drag that does not move is the mouse's button down and up at the field's
    // middle (the macOS agent: MouseMoved, LeftMouseDown, a LeftMouseDragged at
    // the same point, LeftMouseUp), which an overlay's onPressOutside hears as
    // React's pointerdown. No hold option: agents refuse any hold but their own.
    // The empty paste then makes sure the input has the focus, as before.
    const field = inputFieldOf(app, selector);
    await app.drag(field, {});
    await app.paste(field, { text: "" });
    clickPath = "paste";
  }
};

const withModifiers = async (app: App, modifiers: string[], act: () => Promise<void>): Promise<void> => {
  const keys = modifiers.join("+");
  try {
    await app.keyboard.down(keys);
  } catch (error) {
    throw new NotDrivableHere(`nsh test holds modifier keys only headless and on Linux (Keyboard.down): ${String(error).slice(0, 200)}`);
  }
  try {
    await act();
  } finally {
    await app.keyboard.up(keys);
  }
};

const ensureLive = (token: RowToken): void => {
  if (token.cancelled) throw new RowCancelled("cancelled: the row's time ran out");
};

const pause = async (app: App, ms: number, token: RowToken): Promise<void> => {
  let left = ms;
  while (left > 0) {
    ensureLive(token);
    const slice = Math.min(left, PAUSE_SLICE_MS);
    await app.wait(slice);
    left -= slice;
  }
  ensureLive(token);
};

const waitShown = async (app: App, selector: string, token: RowToken): Promise<void> => {
  const deadline = Date.now() + STEP_WAIT_MS;
  while (!app.shows(selector)) {
    if (Date.now() > deadline) throw new Error(`not on screen after ${STEP_WAIT_MS / 1000}s: ${selector}`);
    await pause(app, PAUSE_SLICE_MS, token);
  }
  ensureLive(token);
};

const runOp = async (app: App, op: Op, token: RowToken, host: GeometryHost): Promise<void> => {
  ensureLive(token);
  switch (op.op) {
    case "click": {
      if ((op.clickCount ?? 1) > 1) throw new NotDrivableHere("nsh test has no double click");
      if (op.button === "middle") throw new NotDrivableHere("nsh test has no middle mouse button");
      const selector = selectorFor(op.target);
      if (op.ifShown && !shown(app, op.when ? selectorFor(op.when) : selector)) return;
      await waitShown(app, selector, token);
      const modifiers = op.modifiers ?? [];
      if (modifiers.length > 0) await withModifiers(app, modifiers, () => app.press(selector));
      else await pressOrFocusInput(app, selector);
      return;
    }
    case "rightClick":
    case "hover":
    case "longPress": {
      const selector = selectorFor(op.target);
      await waitShown(app, selector, token);
      if (op.op === "rightClick") await app.rightClick(selector);
      else if (op.op === "longPress") await app.longPress(selector);
      else await app.hover(selector);
      return;
    }
    case "focus":
      throw new NotDrivableHere("nsh test cannot move the focus to a view without pressing it");
    case "dragTo": {
      const from = selectorFor(op.target);
      const to = selectorFor(op.to);
      await waitShown(app, from, token);
      await waitShown(app, to, token);
      const start = app.layout(from);
      const end = app.layout(to);
      if (!start || !end) throw new Error(`no layout for ${start ? to : from}`);
      const a = centerOf(start);
      const b = dropPoint(end, op.place);
      await app.drag(from, { x: b.x - a.x, y: b.y - a.y });
      return;
    }
    case "scrollUntil": {
      const selector = selectorFor(op.target);
      const until = selectorFor(op.until);
      await waitShown(app, selector, token);
      for (let attempt = 0; attempt < 25; attempt += 1) {
        if (shown(app, until)) return;
        ensureLive(token);
        await app.scroll(selector, op.distance);
        await pause(app, 200, token);
      }
      throw new Error(`${until} did not come into view`);
    }
    case "key":
      if (op.target) throw new NotDrivableHere("nsh test cannot move the focus to a view without pressing it");
      for (const chord of op.keys.split(" ")) {
        ensureLive(token);
        await app.keyboard.press(keysFor(chord));
      }
      return;
    case "type": {
      if (op.target) {
        const selector = selectorFor(op.target);
        await waitShown(app, selector, token);
        await app.type(selector, op.text);
        return;
      }
      for (const char of op.text) {
        ensureLive(token);
        await app.keyboard.press(char === " " ? "space" : char);
      }
      return;
    }
    case "scroll": {
      const selector = op.region === "chat" || !op.target ? "id:transcript" : selectorFor(op.target);
      await waitShown(app, selector, token);
      await app.scroll(selector, op.distance);
      return;
    }
    case "drag": {
      const selector = selectorFor(op.target);
      await waitShown(app, selector, token);
      await app.drag(selector, { x: op.x, y: op.y });
      return;
    }
    case "menu": {
      const entries = app.menu();
      const entry = entries?.find((item) => item.label === op.label || item.label.endsWith(` > ${op.label}`));
      if (entry) {
        await app.chooseMenuItem(entry.label);
        return;
      }
      const selector = [`role:menuitem[${op.label}]`, `label:${op.label}`, `text:${op.label}`].find((candidate) => app.shows(candidate));
      if (!selector) throw new Error(`no menu item ${op.label}${entries ? ` (the menu holds ${entries.map((item) => item.label).join(", ")})` : ""}`);
      await app.press(selector);
      return;
    }
    case "wait":
      await pause(app, op.ms, token);
      return;
    case "viewport": {
      const lookup = lookupIn(host);
      const width = evalExpr(op.width, lookup);
      const height = evalExpr(op.height, lookup);
      if (width === null || height === null) throw new Error(`viewport ${op.text}: a name in it has no value`);
      await app.setViewport(Math.round(width), Math.round(height));
      host.viewport.width = Math.round(width);
      host.viewport.height = Math.round(height);
      await pause(app, 300, token);
      return;
    }
    case "dragBy": {
      if (op.ifShown && !readBox(host, op.when ? { region: null, target: op.when } : op)) return;
      const box = readBox(host, op);
      const dx = dragByOf(host, op.dx);
      if (!box) throw new Error(`not on screen: ${describeSource(host, op)}`);
      if (dx === null) throw new Error(`drag by dx=${op.text}: a name in it has no value`);
      if (op.region === "leftZone") throw new NotDrivableHere("the test build has no left context zone to drag");
      await app.drag(op.target ? selectorFor(op.target) : describeSource(host, op), { x: dx });
      return;
    }
    case "writeStore":
      throw new NotDrivableHere("nsh test cannot write the app's storage (app.storage() is read-only), so the saved width is not restored here");
    case "checkpoint":
    case "measure":
    case "read":
    case "layoutCheck":
    case "storeCheck":
      throw new Error(`${op.op} is read by runRow, not run as an act`);
  }
};

const shownCount = (app: App, selector: string): number => {
  const total = app.count(selector);
  if (total <= 1) return total === 1 && shown(app, selector) ? 1 : 0;
  let count = 0;
  for (let index = 0; index < total; index += 1) if (shown(app, `${selector} >> nth=${index}`)) count += 1;
  return count;
};

const firstShown = (app: App, selector: string): string | null => {
  const total = app.count(selector);
  if (total <= 1) return total === 1 && shown(app, selector) ? selector : null;
  for (let index = 0; index < total; index += 1) if (shown(app, `${selector} >> nth=${index}`)) return `${selector} >> nth=${index}`;
  return null;
};

const ruleAllowsSubstring = (rule: TextRule | null | undefined): boolean => Boolean(rule && (rule.mode === "substring" || rule.fallback));

const firstTextMatching = (app: App, rule: TextRule): string | null => {
  const pattern = new RegExp(rule.js, "u");
  return app.texts().find((text) => pattern.test(text))?.slice(0, 200) ?? null;
};

const checkTarget = (app: App, target: Target): CheckTarget => {
  const exact = selectorFor(target);
  if (target.by !== "text") {
    const count = shownCount(app, exact);
    return { selector: exact, first: count > 0 ? firstShown(app, exact) : null, count, textMatch: null };
  }
  const rule = target.text ?? null;
  if (!rule || rule.mode !== "substring") {
    const count = shownCount(app, exact);
    if (count > 0) return { selector: exact, first: firstShown(app, exact), count, textMatch: { mode: "exact", text: target.value.trim(), count } };
  }
  if (rule && ruleAllowsSubstring(rule)) {
    const substring = selectorFor(target, "substring");
    const count = shownCount(app, substring);
    if (count > 0) return { selector: substring, first: firstShown(app, substring), count, textMatch: { mode: "substring", text: firstTextMatching(app, rule), count } };
    if (rule.mode === "substring") return { selector: substring, first: null, count: 0, textMatch: { mode: null, text: null, count: 0 } };
  }
  return { selector: exact, first: null, count: 0, textMatch: { mode: null, text: null, count: 0 } };
};

const screenText = (app: App, want: string, rule: TextRule | null): Checked => {
  const texts = app.texts();
  const exact = rule && rule.mode === "substring" ? [] : texts.filter((text) => text.trim() === want);
  if (exact.length > 0) return { kind: "text", ok: true, detail: `screen text has "${want}" (exact, ${exact.length} shown)`, textMatch: { mode: "exact", text: exact[0], count: exact.length } };
  if (rule && ruleAllowsSubstring(rule)) {
    const pattern = new RegExp(rule.js, "u");
    const found = texts.filter((text) => pattern.test(text));
    if (found.length > 0) return { kind: "text", ok: true, detail: `screen text has "${want}" (substring, ${found.length} shown)`, textMatch: { mode: "substring", text: found[0].slice(0, 200), count: found.length } };
  }
  return { kind: "text", ok: false, detail: `screen text lacks "${want}" (${rule && ruleAllowsSubstring(rule) ? "exact or substring" : "exact only"})`, textMatch: { mode: null, text: null, count: 0 } };
};

const textWithin = (app: App, first: string, want: string, rule: TextRule | null): Checked => {
  const exact = rule && rule.mode === "substring" ? 0 : shownCount(app, `${first} >> text:${want}`);
  if (exact > 0) return { kind: "text", ok: true, detail: `${first} has "${want}" (exact)`, textMatch: { mode: "exact", text: want, count: exact } };
  if (rule && ruleAllowsSubstring(rule)) {
    const found = shownCount(app, `${first} >> text:/${rule.rust}/`);
    if (found > 0) return { kind: "text", ok: true, detail: `${first} has "${want}" (substring)`, textMatch: { mode: "substring", text: firstTextMatching(app, rule), count: found } };
  }
  return { kind: "text", ok: false, detail: `${first} lacks "${want}" (${rule && ruleAllowsSubstring(rule) ? "exact or substring" : "exact only"})`, textMatch: { mode: null, text: null, count: 0 } };
};

const checkOnce = (app: App, check: Assert, host: GeometryHost): Checked => {
  if (check.kind === "layout" && check.layout) return fromGeometry(check.kind, layoutCheckOnce(host, check.layout));
  if (check.kind === "store" && check.store) return fromGeometry(check.kind, storeCheckOnce(host, check.store));
  const resolved = check.target ? checkTarget(app, check.target) : null;
  const selector = resolved ? resolved.selector : null;
  const textMatch = resolved ? resolved.textMatch : null;
  const count = resolved ? resolved.count : 0;
  switch (check.kind) {
    case "visible":
      if (!selector) return { kind: check.kind, ok: null, detail: "visible without a target" };
      return { kind: check.kind, ok: count > 0, detail: `${selector}: ${count > 0 ? `shown (${count})` : "not shown"}`, textMatch };
    case "hidden":
      if (!selector) return { kind: check.kind, ok: null, detail: "hidden without a target" };
      return { kind: check.kind, ok: count === 0, detail: `${selector}: ${count > 0 ? `still shown (${count})` : "gone"}`, textMatch };
    case "text": {
      const want = String(check.value ?? "").trim();
      if (!resolved) return screenText(app, want, check.valueText ?? null);
      if (!resolved.first) return { kind: check.kind, ok: false, detail: `${resolved.selector}: not shown`, textMatch };
      return textWithin(app, resolved.first, want, check.valueText ?? null);
    }
    case "count": {
      if (!selector) return { kind: check.kind, ok: null, detail: "count without a target" };
      return { kind: check.kind, ok: count === Number(check.value), detail: `${selector}: ${count} shown, expected ${String(check.value)}`, textMatch };
    }
    case "focused":
      return { kind: check.kind, ok: null, detail: `focus not readable from nsh test: ${describe(check.target)}` };
    case "attr":
      return checkAttr(app, check, resolved ? resolved.first ?? resolved.selector : null);
    case "route":
      return { kind: check.kind, ok: null, detail: `the test build has no route to read: ${String(check.value)}` };
    case "store":
      return { kind: check.kind, ok: null, detail: `store not readable from nsh test: ${String(check.value)}` };
    case "layout":
      return { kind: check.kind, ok: null, detail: "layout assert without its comparison" };
  }
};

const check = async (app: App, assertion: Assert, token: RowToken, host: GeometryHost): Promise<Checked> => {
  const deadline = Date.now() + ASSERT_WAIT_MS;
  let result = checkOnce(app, assertion, host);
  while (result.ok === false && Date.now() < deadline) {
    await pause(app, 200, token);
    result = checkOnce(app, assertion, host);
  }
  return result;
};

const geometryCheck = async (app: App, op: LayoutCheckOp | StoreCheckOp, token: RowToken, host: GeometryHost): Promise<GeometryCheck> => {
  const once = (): GeometryCheck => (op.op === "layoutCheck" ? layoutCheckOnce(host, op) : storeCheckOnce(host, op));
  const deadline = Date.now() + CHECKPOINT_WAIT_MS;
  let read = once();
  while (read.ok === false && Date.now() < deadline) {
    await pause(app, 200, token);
    read = once();
  }
  return read;
};

const MOUSE_PARK = "id:shell-header";

const parkMouse = async (app: App, token: RowToken): Promise<void> => {
  if (!app.shows(MOUSE_PARK)) return;
  await app.hover(MOUSE_PARK).catch(() => undefined);
  await pause(app, 300, token);
};

const rowResetCondition = (op: Op): string | null => (op.op === "click" ? selectorFor(op.when ?? op.target) : null);

const runRowReset = async (app: App, plan: Plan, token: RowToken, host: GeometryHost, evidence: Evidence): Promise<void> => {
  const actions = evidence.resetActions ?? [];
  for (const { step, op } of plan.rowReset) {
    try {
      if (op.op === "viewport") {
        const before = `${host.viewport.width}x${host.viewport.height}`;
        await runOp(app, op, token, host);
        const after = `${host.viewport.width}x${host.viewport.height}`;
        if (before !== after) actions.push({ action: "viewport", target: after, reason: "row reset" });
        continue;
      }
      const condition = rowResetCondition(op);
      if (condition && shown(app, condition)) {
        await runOp(app, op, token, host);
        await pause(app, 300, token);
        actions.push({ action: "press", target: describe("target" in op ? op.target ?? null : null), reason: "row reset" });
      }
    } catch (error) {
      if (error instanceof RowCancelled) throw error;
      actions.push({ action: op.op === "viewport" ? "viewport" : "press", target: step, reason: `row reset failed: ${String(error).slice(0, 200)}` });
    }
  }
  if (actions.length > 0) evidence.resetActions = actions;
};

const runTeardown = async (app: App, plan: Plan, token: RowToken, host: GeometryHost): Promise<TeardownResult> => {
  const steps: TeardownStepResult[] = [];
  for (const { step, op } of plan.teardown) {
    if (op.op === "writeStore" && op.otherwise && steps.every((item) => item.ok)) {
      steps.push({ step, ok: true, detail: "skipped: no earlier step failed" });
      continue;
    }
    try {
      if (op.op === "measure") host.values.set(op.name, await measureSteady(host, op, op.prop));
      else if (op.op === "read") host.values.set(op.name, await readStore(host, op.store, op.path, op.fallback, op.fallbackText));
      else await runOp(app, op, token, host);
      await pause(app, 250, token);
      steps.push({ step, ok: true, detail: "done" });
    } catch (error) {
      if (error instanceof RowCancelled) throw error;
      steps.push({ step, ok: false, detail: String(error).slice(0, 300) });
    }
  }
  return { ok: steps.every((item) => item.ok), steps };
};

export const CLOSE_SEARCH = "label:Close search";
export const CANCEL_RENAME = "label:Cancel renaming session";

const labelsIn = (node: AccessibilityNode): string[] => [...(node.label ? [node.label] : []), ...node.children.flatMap(labelsIn)];

export const labelsSeen = (app: App, target: Target): string[] => {
  const scope = target.scopeTarget ? selectorFor(target.scopeTarget) : null;
  try {
    const root = scope ? app.accessibility(scope) : app.accessibility();
    if (!root) return [`(${scope ?? "the screen"} is not on screen)`];
    return [...new Set(labelsIn(root))].slice(0, 60).map((label) => label.slice(0, 80));
  } catch (error) {
    return [`(labels not readable: ${String(error).slice(0, 120)})`];
  }
};

const nodesWithRole = (node: AccessibilityNode | null, role: string): AccessibilityNode[] => {
  if (!node) return [];
  const own = node.role === role ? [node] : [];
  return [...own, ...node.children.flatMap((child) => nodesWithRole(child, role))];
};

const roleNodeShown = (app: App, node: AccessibilityNode): boolean => (node.name ? shown(app, `role:${node.role ?? ""}[${node.name}]`) : true);

export const MENU_ESCAPES = 3;

const menuShown = (app: App): boolean => nodesWithRole(app.accessibility(), "menu").some((node) => roleNodeShown(app, node));

export const reset = async (app: App, token: RowToken, actions: ResetAction[] = []): Promise<ResetAction[]> => {
  ensureLive(token);
  ensureNoUnsavedDialog((selector) => shown(app, selector));
  if (app.menu() !== null) await app.closeMenu();
  ensureLive(token);
  await app.keyboard.press("escape");
  await pause(app, 300, token);
  for (let presses = 1; presses < MENU_ESCAPES && menuShown(app); presses += 1) {
    ensureLive(token);
    await app.keyboard.press("escape");
    await pause(app, 300, token);
    actions.push({ action: "press", target: "escape", reason: "menu left open" });
  }
  if (shown(app, CLOSE_SEARCH)) {
    ensureLive(token);
    await app.press(CLOSE_SEARCH);
    await pause(app, 300, token);
    actions.push({ action: "press", target: CLOSE_SEARCH, reason: "conversation search left open" });
  }
  if (shown(app, CANCEL_RENAME)) {
    ensureLive(token);
    await app.press(CANCEL_RENAME);
    await pause(app, 300, token);
    actions.push({ action: "press", target: CANCEL_RENAME, reason: "rename editor left open" });
  }
  return actions;
};

const opLabel = (op: Op): string => {
  if ("target" in op && op.target) return `${op.op} ${selectorFor(op.target)}`;
  if (op.op === "key") return `key ${op.keys}`;
  if (op.op === "menu") return `menu ${op.label}`;
  return op.op;
};

const CONVERSATION_SEARCH_LABEL = "Search this conversation";

const descendantsOf = (node: AccessibilityNode): AccessibilityNode[] => node.children.flatMap((child) => [child, ...descendantsOf(child)]);

export const conversationSearchOf = (app: App): ConversationSearch | null => {
  const bar = nodesWithRole(app.accessibility(), "search").find((node) => descendantsOf(node).some((child) => child.label === CONVERSATION_SEARCH_LABEL));
  if (!bar) return null;
  const inside = descendantsOf(bar);
  const marked = inside.findIndex((node) => node.role === "status");
  const guessed = inside.findIndex((node) => Boolean(node.label) && node.label !== CONVERSATION_SEARCH_LABEL && node.role !== "button");
  const index = marked >= 0 ? marked : guessed;
  const node = index >= 0 ? inside[index] : null;
  const readFrom: StatusSource | null = node ? { how: marked >= 0 ? "role-status" : "heuristic", role: node.role ?? null, label: node.label ?? null, index } : null;
  return { query: app.value(`label:${CONVERSATION_SEARCH_LABEL}`), status: node ? node.label ?? node.name : null, readFrom };
};

const describeBaseline = (target: BaselineTarget): string => (target.value === null ? `role:${target.role ?? ""} (any name)` : selectorFor({ ...target, value: target.value }));

export const FOCUS_UNREADABLE = "focus not readable from nsh test: unchecked";

const readExpectation = (app: App, state: ExpectState, target: BaselineTarget): ExpectationRead => {
  if (state === "focused") return { met: null, seen: FOCUS_UNREADABLE };
  let seen: string;
  let shownNow: boolean;
  let textMatch: TextMatch | null = null;
  if (target.value === null) {
    const matches = nodesWithRole(app.accessibility(), target.role ?? "").filter((node) => roleNodeShown(app, node));
    shownNow = matches.length > 0;
    seen = shownNow ? `${matches.length} shown; the first is role=${matches[0].role ?? "(none)"} named "${matches[0].name.slice(0, 160)}"${matches[0].name ? "" : " (no name: its layout cannot be read, so it counts as shown)"}` : "nothing shown";
  } else {
    const resolved = checkTarget(app, { ...target, value: target.value });
    textMatch = resolved.textMatch;
    shownNow = resolved.count > 0;
    const node = resolved.first ? app.accessibility(resolved.first) : null;
    seen = shownNow ? `${resolved.count} shown; the first is role=${node?.role ?? "(none)"} named "${(node?.name ?? "").slice(0, 160)}"` : "nothing shown";
  }
  return { met: state === "hidden" ? !shownNow : shownNow, seen, textMatch };
};

const checkBaseline = (app: App, plan: Plan): BaselineResult[] => plan.baseline.map((check) => {
  const { met, seen, textMatch } = readExpectation(app, check.state, check.target);
  return { state: check.state, target: describeBaseline(check.target), source: check.source, met, seen, textMatch };
});


export const checkCheckpoint = async (app: App, op: CheckpointOp, token: RowToken): Promise<CheckpointResult> => {
  const deadline = Date.now() + CHECKPOINT_WAIT_MS;
  let read = readExpectation(app, op.state, op.target);
  while (read.met === false && Date.now() < deadline) {
    await pause(app, 200, token);
    read = readExpectation(app, op.state, op.target);
  }
  return { checkpoint: op.checkpoint, step: op.step, state: op.state, target: selectorFor(op.target), ok: read.met, seen: read.seen, textMatch: read.textMatch };
};

interface RowProgress {
  acted: boolean;
}

const finish = async (app: App, plan: Plan, options: RunOptions, evidence: Evidence, token: RowToken): Promise<void> => {
  await pause(app, 400, token);
  const file = `${options.out}/nsh/${plan.id}.png`;
  evidence.screenshot = await app.screenshot(file).then(() => file, () => null);
  // The diagnostic layout of the row's first target: a text target can match several views (a word
  // in four transcript parts), so read the first one shown. Its ambiguity is not the row's result.
  const first = plan.asserts.find((assertion) => assertion.target !== null)?.target ?? null;
  evidence.layout = null;
  if (first) {
    try {
      const shownSelector = firstShown(app, selectorFor(first));
      evidence.layout = shownSelector ? app.layout(shownSelector) : null;
    } catch {
      evidence.layout = null;
    }
  }
  evidence.texts = truncate(app.texts());
  evidence.conversationSearch = conversationSearchOf(app);
};

const geometryRead = async (app: App, op: Op, token: RowToken, host: GeometryHost, evidence: Evidence): Promise<GeometryRead | null> => {
  if (op.op === "measure" || op.op === "read") {
    const measured = op.op === "measure" ? await measureSteady(host, op, op.prop) : await readStore(host, op.store, op.path, op.fallback, op.fallbackText);
    host.values.set(op.name, measured);
    evidence.measures = { ...evidence.measures, [op.name]: measured };
    return { step: op.step, ok: measured.value !== null, detail: measured.value === null ? `${op.name}: ${measured.why ?? "no value"}` : `${op.name} = ${measured.value} (${measured.from})` };
  }
  if (op.op === "layoutCheck" || op.op === "storeCheck") {
    const read = await geometryCheck(app, op, token, host);
    return { step: op.step, ok: read.ok, detail: read.detail };
  }
  return null;
};

const leftoverHost = (app: App, plan: Plan, token: RowToken): LeftoverHost => ({
  app,
  shown: (selector) => shown(app, selector),
  pause: (ms) => pause(app, ms, token),
  expected: plan.baseline.flatMap(({ state, target }) => {
    const first = state === "hidden" || target.value === null ? null : checkTarget(app, { ...target, value: target.value }).first;
    return first === null ? [] : [first];
  }),
  keepPanel: plan.ops.some((op) => (op.op === "measure" || op.op === "layoutCheck") && op.baseline === true && (op.region === "panel" || op.region === "handle")),
});

const runRow = async (app: App, plan: Plan, options: RunOptions, token: RowToken, previous: string | null, host: GeometryHost, progress: RowProgress): Promise<Outcome> => {
  const evidence: Evidence = { screenshot: null, texts: [], layout: null };
  drvTrace("row-start", { id: plan.id });
  const resetActions: ResetAction[] = [];
  const baselineMiss = async (reason: string, readSearch = true): Promise<Outcome> => {
    const file = `${options.out}/nsh/${plan.id}.png`;
    evidence.screenshot = await app.screenshot(file).then(() => file, () => null);
    evidence.texts = truncate(app.texts());
    if (readSearch) evidence.conversationSearch = conversationSearchOf(app);
    evidence.resetAfter = { by: previous, seen: reason };
    return { result: "baseline-not-met", reason, evidence };
  };
  const resetFailed = (error: string): Promise<Outcome> => {
    if (resetActions.length > 0) evidence.resetActions = resetActions;
    return baselineMiss(`reset failed: ${error.slice(0, 300)}`, false);
  };
  try {
    await reset(app, token, resetActions);
  } catch (error) {
    if (error instanceof RowCancelled) throw error;
    return resetFailed(String(error));
  }
  if (resetActions.length > 0) evidence.resetActions = resetActions;
  if (focusTrace) drvTrace("reset-done", { barShown: shown(app, CLOSE_SEARCH), resetActions });
  if (plan.session) {
    const row = `text:${plan.session} >> nth=0`;
    if (!app.shows(row)) return { result: "not-drivable", reason: `precondition: session "${plan.session}" is not on screen`, evidence };
    ensureLive(token);
    await app.press(row);
    drvTrace("session-pressed", { session: plan.session });
    await pause(app, 1500, token);
  }
  ensureLive(token);
  try {
    await closeLeftovers(leftoverHost(app, plan, token), resetActions);
  } catch (error) {
    if (error instanceof RowCancelled) throw error;
    return resetFailed(String(error));
  }
  if (resetActions.length > 0) evidence.resetActions = resetActions;
  await runRowReset(app, plan, token, host, evidence);
  await parkMouse(app, token);
  const baseline = checkBaseline(app, plan);
  evidence.baseline = baseline;
  if (baseline.some((result) => result.met === false)) {
    return baselineMiss(baseline.filter((result) => result.met === false).map((result) => `baseline: expected ${result.state} ${result.target} (${result.source}); seen: ${result.seen}`).join("; "));
  }
  let stepError: string | null = null;
  let checkpointFailure: string | null = null;
  const checkpoints: CheckpointResult[] = [];
  evidence.checkpoints = checkpoints;
  let assertsBefore: BeforeAssert[] = [];
  for (const [index, op] of plan.ops.entries()) {
    if (op.op === "checkpoint") {
      const result = await checkCheckpoint(app, op, token);
      checkpoints.push(result);
      if (result.ok === false) {
        checkpointFailure = `checkpoint ${op.checkpoint} failed: step ${index + 1}, expect ${op.state} ${result.target}; seen ${result.seen}`;
        break;
      }
      continue;
    }
    const geometry = await geometryRead(app, op, token, host, evidence);
    if (geometry) {
      const atBaseline = (op.op === "measure" || op.op === "read" || op.op === "layoutCheck" || op.op === "storeCheck") && op.baseline === true;
      if (atBaseline) {
        evidence.baselineGeometry = [...(evidence.baselineGeometry ?? []), geometry];
        if (geometry.ok !== true) return baselineMiss(`baseline: ${geometry.step}: ${geometry.ok === null ? `unreadable: ${geometry.detail}` : geometry.detail}`);
        continue;
      }
      if ((op.op === "layoutCheck" || op.op === "storeCheck") && op.checkpoint !== undefined) {
        checkpoints.push({ checkpoint: op.checkpoint, step: op.step, state: op.op === "layoutCheck" ? "layout" : "store", target: op.expectText, ok: geometry.ok, seen: geometry.detail });
        if (geometry.ok === false) {
          checkpointFailure = `checkpoint ${op.checkpoint} failed: step ${index + 1}, ${op.step}; seen ${geometry.detail}`;
          break;
        }
      }
      continue;
    }
    try {
      progress.acted = true;
      if (index === plan.triggerIndex) {
        assertsBefore = readAssertsBefore(plan, (assertion) => checkOnce(app, assertion, host));
        evidence.assertsBefore = assertsBefore;
      }
      clickPath = null;
      drvTrace("op-start", { step: index + 1, op: opLabel(op) });
      await runOp(app, op, token, host);
      await pause(app, op.op === "hover" ? 350 : 250, token);
      if (focusTrace) drvTrace("op-done", { step: index + 1, op: opLabel(op), clickPath, barShown: shown(app, CLOSE_SEARCH) });
    } catch (error) {
      drvTrace("op-error", { step: index + 1, op: opLabel(op), error: String(error).slice(0, 300) });
      if (error instanceof RowCancelled) throw error;
      if (error instanceof NotDrivableHere) return { result: "not-drivable", reason: `step ${index + 1} (${opLabel(op)}): ${error.message}`, evidence };
      stepError = `step ${index + 1} (${opLabel(op)}): ${String(error).slice(0, 300)}`;
      if ("target" in op && op.target && /not on screen/.test(String(error))) evidence.labelsSeen = labelsSeen(app, op.target);
      break;
    }
  }
  ensureLive(token);
  await finish(app, plan, options, evidence, token);
  if (checkpointFailure) return { result: "checkpoint-failed", reason: checkpointFailure, evidence };
  if (stepError) return { result: "fail", reason: stepError, evidence };
  const checked: Checked[] = [];
  for (const assertion of plan.asserts) checked.push(await check(app, assertion, token, host));
  evidence.asserts = checked;
  const unchecked = checked.filter((item) => item.ok === null);
  const outcome = checkedOutcome({ plan, checked, assertsBefore });
  const readCheckpoints = checkpoints.filter((item) => item.ok !== null);
  if (outcome.result !== "fail" && unchecked.length === checked.length && readCheckpoints.length === 0) {
    const nothing = [...unchecked.map((item) => item.detail), ...checkpoints.map((item) => `checkpoint ${item.checkpoint} ${item.seen}`)];
    return { result: "not-drivable", reason: `no assert or checkpoint nsh test can check (${nothing.join("; ") || "none"})`, evidence };
  }
  const notes = [
    ...unchecked.map((item) => item.detail),
    ...checkpoints.filter((item) => item.ok === null).map((item) => `checkpoint ${item.checkpoint} (expect ${item.state} ${item.target}) ${item.seen}`),
  ];
  const uncheckedNote = notes.length > 0 ? `unchecked: ${notes.join("; ")}` : null;
  return { result: outcome.result, reason: outcomeReason(outcome, uncheckedNote), evidence };
};

const emit = (id: string, outcome: Outcome | { result: Result; reason: string | null; evidence: Evidence | null }): void => {
  console.log(MARKER + JSON.stringify({ id, side: "nsh", result: outcome.result, reason: outcome.reason, evidence: outcome.evidence ?? { screenshot: null, texts: [], layout: null } }));
};

const settledWithin = (promise: Promise<unknown>, ms: number): Promise<boolean> => new Promise((resolve) => {
  const timer = setTimeout(() => resolve(false), ms);
  promise.then(() => { clearTimeout(timer); resolve(true); }, () => { clearTimeout(timer); resolve(true); });
});

/**
 * Whether a row could have left the state a later row's baseline missed: it acted, or one of its own
 * reset steps failed after it started changing the screen. A reset stopped before it ran anything —
 * an unsaved-changes dialog already open — is the earlier row's state, not this row's.
 */
export const leftStateBehind = (outcome: Outcome, acted: boolean): boolean => acted
  || Boolean(outcome.evidence?.resetActions?.some((action) => /row reset failed/.test(action.reason)));

const overtime = (id: string, left: number, options: RunOptions): Pick<Outcome, "result" | "reason"> => (left < options.rowTimeoutMs
  ? { result: "not-drivable", reason: `not run: the NSH run's budget of ${Math.round(options.budgetMs / 1000)}s was spent ${Math.round(left / 1000)}s into this row` }
  : { result: "fail", reason: `row ${id} took over ${Math.round(options.rowTimeoutMs / 1000)}s` });

export const runPlans = async (app: App, plans: Plan[], options: RunOptions): Promise<void> => {
  focusTrace = (options.trace ?? "").split(",").includes("chat-focus");
  const deadline = Date.now() + options.budgetMs;
  const counts = { pass: 0, fail: 0, "not-drivable": 0, "baseline-not-met": 0, "checkpoint-failed": 0, "proves-nothing": 0 };
  let stuck: string | null = null;
  let previous: string | null = null;
  let teardownFailure: TeardownFailure | null = null;
  const viewport: Viewport = { ...(options.viewport ?? DEFAULT_VIEWPORT) };
  for (const plan of plans) {
    if (stuck) {
      emit(plan.id, { result: "not-drivable", reason: `not run: row ${stuck} did not stop within ${ROW_STOP_GRACE_MS / 1000}s after its time ran out`, evidence: null });
      counts["not-drivable"] += 1;
      continue;
    }
    if (plan.skip) {
      emit(plan.id, { result: "not-drivable", reason: plan.skip, evidence: null });
      counts["not-drivable"] += 1;
      continue;
    }
    const left = deadline - Date.now();
    if (left < 3000) {
      emit(plan.id, { result: "not-drivable", reason: `not run: the NSH run's budget of ${Math.round(options.budgetMs / 1000)}s was spent`, evidence: null });
      counts["not-drivable"] += 1;
      continue;
    }
    const limit = Math.min(options.rowTimeoutMs, left);
    const token: RowToken = { cancelled: false };
    const progress: RowProgress = { acted: false };
    const host: GeometryHost = { app, locale: plan.locale, rtl: plan.rtl, viewport, values: new Map(), selectorOf: (target) => selectorFor(target), pause: (ms) => pause(app, ms, token) };
    const carried = teardownFailure;
    teardownFailure = null;
    const running = runRow(app, plan, options, token, previous, host, progress).then(async (outcome) => {
      if (carried) outcome.evidence.teardownFailedBefore = carried;
      if (!progress.acted || plan.teardown.length === 0) return outcome;
      const teardown = await runTeardown(app, plan, token, host);
      outcome.evidence.teardown = teardown;
      if (!teardown.ok) teardownFailure = { by: plan.id, error: teardown.steps.filter((item) => !item.ok).map((item) => `${item.step}: ${item.detail}`).join("; ") };
      return outcome;
    });
    let timer = 0;
    const timeout = new Promise<Outcome>((resolve) => {
      timer = setTimeout(() => resolve({ ...overtime(plan.id, left, options), evidence: { screenshot: null, texts: truncate(app.texts()), layout: null } }), limit);
    });
    let outcome: Outcome;
    try {
      outcome = await Promise.race([running, timeout]);
    } catch (error) {
      outcome = { result: "fail", reason: String(error).slice(0, 400), evidence: { screenshot: null, texts: [], layout: null } };
    }
    clearTimeout(timer);
    token.cancelled = true;
    if (!(await settledWithin(running, ROW_STOP_GRACE_MS))) stuck = plan.id;
    if (progress.acted && plan.teardown.length > 0 && !outcome.evidence.teardown && !teardownFailure) teardownFailure = { by: plan.id, error: "not run: the row was cancelled before its teardown" };
    emit(plan.id, outcome);
    // A row that ran no acts (a skipped baseline) cannot have left the state behind; blame the last
    // row that acted or whose own reset failed, not the last id that happened to run.
    if (leftStateBehind(outcome, progress.acted)) previous = plan.id;
    counts[outcome.result] += 1;
  }
  console.log(`actions nsh: ${plans.length} rows: ${counts.pass} pass, ${counts.fail} fail, ${counts["not-drivable"]} not-drivable, ${counts["baseline-not-met"]} baseline-not-met, ${counts["checkpoint-failed"]} checkpoint-failed, ${counts["proves-nothing"]} proves-nothing`);
};
