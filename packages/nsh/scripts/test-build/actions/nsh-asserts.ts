import type { AccessibilityNode, App } from "nsh/test";
import type { GeometryCheck } from "./nsh-geometry";
import type { Assert, AssertKind, BeforeAssert, Checked, CheckedOutcome, Plan, Result } from "./nsh-types";

const SELECTABLE_ROLES = new Set(["option", "tab", "row", "gridcell"]);

const ARIA_STATE_READERS = new Map<string, (node: AccessibilityNode) => string | null>([
  ["aria-selected", (node) => (node.selected || SELECTABLE_ROLES.has(node.role ?? "") ? String(node.selected) : null)],
  ["aria-expanded", (node) => (node.expanded === null || node.expanded === undefined ? null : String(node.expanded))],
  ["aria-checked", (node) => node.checked ?? null],
  ["aria-pressed", (node) => node.pressed ?? null],
  ["aria-disabled", (node) => (node.disabled === null || node.disabled === undefined ? null : String(node.disabled))],
]);

export const checkAttr = (app: App, check: Assert, selector: string | null): Checked => {
  const match = /^\s*([a-z][\w-]*)\s*=\s*(.*?)\s*$/i.exec(check.value === null ? "" : String(check.value));
  if (!selector || !match) return { kind: check.kind, ok: null, detail: `attr without a target or a name=value: ${String(check.value)}` };
  const name = match[1].toLowerCase();
  const read = ARIA_STATE_READERS.get(name);
  if (!read) return { kind: check.kind, ok: null, detail: `${name} not readable from nsh test: ${selector}` };
  const node = app.accessibility(selector);
  if (!node) return { kind: check.kind, ok: false, detail: `${selector}: not shown` };
  const got = read(node);
  if (got === null) return { kind: check.kind, ok: null, detail: `${selector} reports no ${name} state in its accessibility node: unchecked` };
  return { kind: check.kind, ok: got === match[2], detail: `${selector} ${name}=${got}, expected ${match[2]}` };
};

export const fromGeometry = (kind: AssertKind, read: GeometryCheck): Checked => ({ kind, ok: read.ok, detail: read.detail, actual: read.actual, expected: read.expected });

export const readAssertsBefore = (plan: Plan, read: (assertion: Assert) => Checked): BeforeAssert[] => plan.asserts.map((assertion, index) => {
  try {
    const checked = read(assertion);
    return { index, kind: assertion.kind, met: checked.ok === true ? true : checked.ok === false ? false : null, reason: checked.detail };
  } catch (error) {
    return { index, kind: assertion.kind, met: null, reason: `could not be read before the act: ${String(error).slice(0, 200)}` };
  }
});

export const provesNothing = (plan: Plan, assertsBefore: BeforeAssert[]): boolean => plan.unchanged !== true
  && plan.asserts.length > 0
  && assertsBefore.length === plan.asserts.length
  && assertsBefore.every((item) => item.met === true);

export const checkedOutcome = ({ plan, checked, assertsBefore = [] }: { plan: Plan; checked: Checked[]; assertsBefore?: BeforeAssert[] }): CheckedOutcome => {
  const failed = checked.filter((item) => item.ok === false);
  if (failed.length > 0) return { result: "fail", reason: failed.map((item) => `${item.kind}: ${item.detail}`).join("; "), unchecked: 0 };
  const unchecked = checked.filter((item) => item.ok === null);
  if (provesNothing(plan, assertsBefore)) return { result: "proves-nothing", reason: `every assert was already true before the row's trigger: ${plan.asserts.map((assertion) => assertion.kind).join(", ")}`, unchecked: unchecked.length };
  return { result: "pass", reason: unchecked.length ? `unchecked: ${unchecked.map((item) => item.detail).join("; ")}` : null, unchecked: unchecked.length };
};

export const outcomeReason = (outcome: { result: Result; reason: string | null }, uncheckedNote: string | null): string | null => {
  if (outcome.result === "fail") return outcome.reason;
  if (outcome.result === "proves-nothing") return [outcome.reason, uncheckedNote].filter(Boolean).join("; ");
  return uncheckedNote;
};
