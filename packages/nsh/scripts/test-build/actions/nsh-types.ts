import type { ViewLayout } from "nsh/test";
import type { Expr, LayoutSpec, Measure, Prop, Region, StoreSpec } from "./nsh-geometry";

export type By = "aria-label" | "role" | "text" | "testid" | "placeholder";

export interface Target {
  by: By;
  value: string;
  role: string | null;
  scope: string | null;
  scopeTarget?: Target | null;
  nth: number | null;
  match?: TextMode | null;
  text?: TextRule;
}

export interface TextRule {
  mode: TextMode | "auto";
  fallback: boolean;
  js: string;
  rust: string;
}

export type DropPlace = "center" | "before" | "after";

export interface MeasureOp {
  op: "measure";
  name: string;
  region: Region | null;
  target: Target | null;
  prop: Prop;
  baseline: boolean;
  step: string;
}

export interface ReadOp {
  op: "read";
  name: string;
  store: string;
  path: string;
  fallback: Expr | null;
  fallbackText: string | null;
  baseline: boolean;
  step: string;
}

export interface LayoutCheckOp extends LayoutSpec {
  op: "layoutCheck";
  baseline?: boolean;
  checkpoint?: number;
  step: string;
}

export interface StoreCheckOp extends StoreSpec {
  op: "storeCheck";
  baseline?: boolean;
  checkpoint?: number;
  step: string;
}

export type Op =
  | { op: "click"; target: Target; clickCount?: number; modifiers?: string[]; button?: "left" | "middle"; ifShown?: boolean; when?: Target | null }
  | { op: "viewport"; width: Expr; height: Expr; text: string }
  | { op: "dragBy"; region: Region | null; target: Target | null; dx: Expr; text: string; ifShown?: boolean; when?: Target | null }
  | { op: "writeStore"; store: string; path: string; value: Expr; valueText: string; otherwise: boolean }
  | MeasureOp
  | ReadOp
  | LayoutCheckOp
  | StoreCheckOp
  | { op: "rightClick" | "hover" | "longPress" | "focus"; target: Target }
  | { op: "key"; keys: string; target?: Target }
  | { op: "dragTo"; target: Target; to: Target; place: DropPlace }
  | { op: "scrollUntil"; target: Target; until: Target; distance: number }
  | { op: "type"; target: Target | null; text: string }
  | { op: "scroll"; target: Target | null; region?: "chat" | null; distance: number }
  | { op: "drag"; target: Target; x: number; y: number }
  | { op: "menu"; label: string }
  | { op: "wait"; ms: number }
  | { op: "checkpoint"; state: ExpectState; target: Target; checkpoint: number; step: string };

export type ExpectState = "hidden" | "visible" | "focused";

export type CheckpointOp = Extract<Op, { op: "checkpoint" }>;

export interface ExpectationRead {
  met: boolean | null;
  seen: string;
  textMatch?: TextMatch | null;
}

export type AssertKind = "visible" | "hidden" | "text" | "focused" | "count" | "route" | "store" | "attr" | "layout";

export interface Assert {
  kind: AssertKind;
  target: Target | null;
  value: string | number | null;
  layout?: LayoutSpec;
  store?: StoreSpec;
  valueText?: TextRule;
}

export interface TeardownStep {
  step: string;
  op: Op;
}

export interface TeardownStepResult {
  step: string;
  ok: boolean;
  detail: string;
}

export interface TeardownResult {
  ok: boolean;
  steps: TeardownStepResult[];
}

export interface TeardownFailure {
  by: string;
  error: string;
}

export type BaselineTarget = Omit<Target, "value"> & { value: string | null };

export interface BaselineCheck {
  state: ExpectState;
  target: BaselineTarget;
  source: "row" | "default";
}

export interface BaselineResult {
  state: ExpectState;
  target: string;
  source: "row" | "default";
  met: boolean | null;
  seen: string;
  textMatch?: TextMatch | null;
}

export interface ResetAfter {
  by: string | null;
  seen: string;
}

export interface CheckpointResult {
  checkpoint: number;
  step: string;
  state: ExpectState | "layout" | "store";
  target: string;
  ok: boolean | null;
  seen: string;
  textMatch?: TextMatch | null;
}

export interface Plan {
  id: string;
  area: string;
  zone: string;
  trigger: string;
  triggerIndex: number;
  session: string | null;
  preconditions: string[];
  locale: string;
  rtl: boolean;
  baseline: BaselineCheck[];
  ops: Op[];
  asserts: Assert[];
  teardown: TeardownStep[];
  rowReset: TeardownStep[];
  unchanged: boolean;
  skip: string | null;
  mutating: boolean;
}

export type Result = "pass" | "fail" | "not-drivable" | "baseline-not-met" | "checkpoint-failed" | "proves-nothing";

export interface BeforeAssert {
  index: number;
  kind: AssertKind;
  met: boolean | null;
  reason: string | null;
}

export interface CheckedOutcome {
  result: Result;
  reason: string | null;
  unchecked: number;
}

export interface Checked {
  kind: AssertKind;
  ok: boolean | null;
  detail: string;
  textMatch?: TextMatch | null;
  actual?: number | null;
  expected?: number | null;
}

export interface CheckTarget {
  selector: string;
  first: string | null;
  count: number;
  textMatch: TextMatch | null;
}

export interface Evidence {
  screenshot: string | null;
  texts: string[];
  layout: ViewLayout | null;
  asserts?: Checked[];
  assertsBefore?: BeforeAssert[];
  baseline?: BaselineResult[];
  resetActions?: ResetAction[];
  resetAfter?: ResetAfter;
  checkpoints?: CheckpointResult[];
  conversationSearch?: ConversationSearch | null;
  labelsSeen?: string[];
  measures?: Record<string, Measure>;
  baselineGeometry?: GeometryRead[];
  teardown?: TeardownResult;
  teardownFailedBefore?: TeardownFailure;
}

export interface GeometryRead {
  step: string;
  ok: boolean | null;
  detail: string;
}

export interface StatusSource {
  how: "role-status" | "heuristic";
  role: string | null;
  label: string | null;
  index: number;
}

export interface ConversationSearch {
  query: string | null;
  status: string | null;
  readFrom: StatusSource | null;
}

export interface Outcome {
  result: Result;
  reason: string | null;
  evidence: Evidence;
}

export interface RunOptions {
  out: string;
  budgetMs: number;
  rowTimeoutMs: number;
  viewport?: Viewport;
  /** The app's trace areas (OPENCHAMBER_NSH_TRACE); "chat-focus" adds the driver's own `[trace] drv-*` markers. */
  trace?: string;
}

export interface Viewport {
  width: number;
  height: number;
}

export type TextMode = "exact" | "substring";

export interface TextMatch {
  mode: TextMode | null;
  text: string | null;
  count: number;
}

export interface ResetAction {
  action: "press" | "viewport" | "leave";
  target: string;
  reason: string;
}
