import type { App } from "nsh/test";
import type { Target } from "./nsh-types";

export type Region = "row" | "panel" | "chat" | "leftZone" | "handle";
export type Prop = "x" | "y" | "width" | "height" | "start" | "end";
export type Comparison = "==" | "<=" | ">=";

export interface NumExpr {
  t: "num";
  v: number;
}

export interface NameExpr {
  t: "name";
  n: string;
}

export interface NegExpr {
  t: "neg";
  a: Expr;
}

export interface BinExpr {
  t: "bin";
  op: "+" | "-" | "*" | "/";
  a: Expr;
  b: Expr;
}

export interface CoalesceExpr {
  t: "coalesce";
  a: Expr;
  b: Expr;
}

export interface CallExpr {
  t: "call";
  f: "max" | "min";
  args: Expr[];
}

export type Expr = NumExpr | NameExpr | NegExpr | BinExpr | CoalesceExpr | CallExpr;

export interface Source {
  region: Region | null;
  target: Target | null;
}

export interface LayoutSpec extends Source {
  prop: Prop | null;
  name: string | null;
  cmp: Comparison;
  expect: Expr;
  expectText: string;
  tol: number;
}

export interface StoreSpec {
  store: string;
  path: string;
  cmp: Comparison;
  expect: Expr;
  expectText: string;
  tol: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  from: string;
}

export interface Measure {
  value: number | null;
  unit: "pt";
  from: string;
  why: string | null;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface GeometryHost {
  app: App;
  locale: string;
  rtl: boolean;
  viewport: Viewport;
  values: Map<string, Measure>;
  selectorOf: (target: Target) => string;
  pause: (ms: number) => Promise<void>;
}

export interface StoreRead {
  value: number | null;
  found: boolean;
  absent: boolean;
  from: string;
}

export interface GeometryCheck {
  ok: boolean | null;
  actual: number | null;
  expected: number | null;
  detail: string;
}

interface RegionProp {
  region: Region;
  prop: Prop;
}

const REGIONS: Region[] = ["row", "panel", "chat", "leftZone", "handle"];
const PROPS: Prop[] = ["x", "y", "width", "height", "start", "end"];
const HANDLE_LABELS = new Map([["en", "Resize context panel"], ["ar", "تغيير حجم لوحة السياق"]]);
const REGION_SELECTORS = new Map<Region, string>([["row", "id:shell-row"], ["panel", "id:context-panel"], ["chat", "id:shell-main"]]);
const CONSTANTS = new Map([["minPanel", 320], ["minChat", 320]]);

export const LEFT_ZONE_NOTE = "not rendered: the test build has no left context zone, so it reads 0";

const MEASURE_WAIT_MS = 4000;
const STEADY_GAP_MS = 100;
const STORE_WAIT_MS = 2000;

export const handleSelector = (locale: string): string => `label:${HANDLE_LABELS.get(locale) ?? HANDLE_LABELS.get("en") ?? ""}`;

export const regionSelector = (region: Region, locale: string): string | null => (region === "handle" ? handleSelector(locale) : REGION_SELECTORS.get(region) ?? null);

const boxOf = (app: App, selector: string, from: string): Box | null => {
  if (!app.shows(selector)) return null;
  const layout = app.layout(selector);
  if (!layout || layout.hidden) return null;
  return { x: layout.x, y: layout.y, width: layout.width, height: layout.height, from };
};

export const describeSource = (host: GeometryHost, source: Source): string => {
  if (source.target) return host.selectorOf(source.target);
  if (!source.region) return "(none)";
  return regionSelector(source.region, host.locale) ?? `${source.region} (${LEFT_ZONE_NOTE})`;
};

export const readBox = (host: GeometryHost, source: Source): Box | null => {
  if (source.target) {
    const selector = host.selectorOf(source.target);
    return boxOf(host.app, selector, selector);
  }
  if (source.region === "leftZone") return { x: 0, y: 0, width: 0, height: 0, from: LEFT_ZONE_NOTE };
  const selector = source.region ? regionSelector(source.region, host.locale) : null;
  if (!selector) return null;
  const box = boxOf(host.app, selector, selector);
  if (!box || source.region !== "panel") return box;
  const handle = handleSelector(host.locale);
  const node = host.app.shows(handle) ? host.app.accessibility(handle) : null;
  return { ...box, from: `${selector}; the handle's accessibility value ${node?.value ?? "(none)"}` };
};

export const propOf = (box: Box, prop: Prop, rtl: boolean): number => {
  if (prop === "start") return rtl ? box.x + box.width : box.x;
  if (prop === "end") return rtl ? box.x : box.x + box.width;
  return box[prop];
};

export const regionPropOf = (name: string): RegionProp | null => {
  const match = /^(\w+)\.(\w+)$/.exec(name);
  const region = match ? REGIONS.find((entry) => entry === match[1]) : undefined;
  const prop = match ? PROPS.find((entry) => entry === match[2]) : undefined;
  return region && prop ? { region, prop } : null;
};

export const evalExpr = (ast: Expr, lookup: (name: string) => number | null): number | null => {
  switch (ast.t) {
    case "num":
      return ast.v;
    case "name":
      return lookup(ast.n);
    case "neg": {
      const value = evalExpr(ast.a, lookup);
      return value === null ? null : -value;
    }
    case "coalesce":
      return evalExpr(ast.a, lookup) ?? evalExpr(ast.b, lookup);
    case "call": {
      const values = ast.args.map((arg) => evalExpr(arg, lookup));
      const known = values.filter((value) => value !== null);
      if (known.length !== values.length) return null;
      return ast.f === "max" ? Math.max(...known) : Math.min(...known);
    }
    case "bin": {
      const a = evalExpr(ast.a, lookup);
      const b = evalExpr(ast.b, lookup);
      if (a === null || b === null) return null;
      if (ast.op === "+") return a + b;
      if (ast.op === "-") return a - b;
      if (ast.op === "*") return a * b;
      return b === 0 ? null : a / b;
    }
  }
};

export const namesOf = (ast: Expr): string[] => {
  switch (ast.t) {
    case "num":
      return [];
    case "name":
      return [ast.n];
    case "neg":
      return namesOf(ast.a);
    case "call":
      return ast.args.flatMap(namesOf);
    case "bin":
    case "coalesce":
      return [...namesOf(ast.a), ...namesOf(ast.b)];
  }
};

export const lookupIn = (host: GeometryHost) => (name: string): number | null => {
  if (name === "viewport.width") return host.viewport.width;
  if (name === "viewport.height") return host.viewport.height;
  const constant = CONSTANTS.get(name);
  if (constant !== undefined) return constant;
  const known = host.values.get(name);
  if (known) return known.value;
  const live = regionPropOf(name);
  if (!live) return null;
  const box = readBox(host, { region: live.region, target: null });
  return box ? propOf(box, live.prop, host.rtl) : null;
};

export const compare = (actual: number, cmp: Comparison, expected: number, tol: number): boolean => {
  if (cmp === "==") return Math.abs(actual - expected) <= tol;
  if (cmp === "<=") return actual <= expected + tol;
  return actual >= expected - tol;
};

export const measureSteady = async (host: GeometryHost, source: Source, prop: Prop): Promise<Measure> => {
  const deadline = Date.now() + MEASURE_WAIT_MS;
  let seen = "nothing to read";
  while (Date.now() < deadline) {
    const first = readBox(host, source);
    await host.pause(STEADY_GAP_MS);
    const second = readBox(host, source);
    if (first && second) {
      const a = propOf(first, prop, host.rtl);
      const b = propOf(second, prop, host.rtl);
      if (Math.abs(a - b) < 0.01) return { value: b, unit: "pt", from: second.from, why: null };
      seen = `reads ${a} then ${b}`;
    } else {
      seen = `${describeSource(host, source)} not on screen`;
    }
  }
  return { value: null, unit: "pt", from: describeSource(host, source), why: `no two equal reads ${STEADY_GAP_MS} ms apart within ${MEASURE_WAIT_MS / 1000} s (${seen})` };
};

export type JsonValue = number | string | boolean | null | JsonValue[] | JsonObject;

export interface JsonObject {
  [key: string]: JsonValue;
}

export const childOf = (value: JsonValue | undefined, key: string): JsonValue | undefined => {
  if (value === undefined || value === null || Array.isArray(value) || !(value instanceof Object)) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
};

export const parseJson = (raw: string): JsonValue | undefined => {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

export const readStoreOnce = (app: App, store: string, path: string): StoreRead => {
  const raw = Object.entries(app.storage()).find(([key]) => key === store)?.[1];
  if (raw === undefined) return { value: null, found: false, absent: true, from: `app.storage() has no ${store}` };
  const parsed = parseJson(raw);
  if (parsed === undefined) return { value: null, found: false, absent: false, from: `app.storage()["${store}"] is not JSON` };
  let value = childOf(parsed, "state");
  for (const key of path.split(".")) value = childOf(value, key);
  const where = `app.storage()["${store}"].state.${path}`;
  if (value === undefined || value === null) return { value: null, found: true, absent: true, from: `${where} is absent` };
  if (!Number.isFinite(value)) return { value: null, found: true, absent: false, from: `${where} is not a number` };
  return { value: Number(value), found: true, absent: false, from: where };
};

const unknownNames = (host: GeometryHost, expect: Expr): string[] => namesOf(expect).filter((name) => lookupIn(host)(name) === null);

export const readStore = async (host: GeometryHost, store: string, path: string, fallback: Expr | null, fallbackText: string | null): Promise<Measure> => {
  await host.app.waitUntil(() => readStoreOnce(host.app, store, path).found, { timeout: STORE_WAIT_MS }).catch(() => undefined);
  const read = readStoreOnce(host.app, store, path);
  if (read.value !== null) return { value: read.value, unit: "pt", from: read.from, why: null };
  if (read.found && read.absent && fallback) {
    const value = evalExpr(fallback, lookupIn(host));
    if (value !== null) return { value, unit: "pt", from: `${read.from}; the row's fallback ${fallbackText ?? ""} = ${value}`, why: null };
    return { value: null, unit: "pt", from: read.from, why: `${read.from}, and its fallback ${fallbackText ?? ""} has no value for ${unknownNames(host, fallback).join(", ")}` };
  }
  return { value: null, unit: "pt", from: read.from, why: `not readable within ${STORE_WAIT_MS / 1000} s: ${read.from}` };
};

const judged = (host: GeometryHost, label: string, actual: number | null, cmp: Comparison, expect: Expr, expectText: string, tol: number, actualFrom: string): GeometryCheck => {
  const expected = evalExpr(expect, lookupIn(host));
  if (actual === null) return { ok: null, actual, expected, detail: `${label} not readable (${actualFrom}): unchecked` };
  if (expected === null) return { ok: null, actual, expected, detail: `${label} ${cmp} ${expectText}: no value for ${unknownNames(host, expect).join(", ") || "the expression"}: unchecked` };
  const ok = compare(actual, cmp, expected, tol);
  return { ok, actual, expected, detail: `${label} = ${actual} pt, expected ${cmp} ${expectText} = ${expected} ±${tol} (${actualFrom})` };
};

export const layoutCheckOnce = (host: GeometryHost, spec: LayoutSpec): GeometryCheck => {
  if (spec.name) {
    const known = host.values.get(spec.name);
    return judged(host, spec.name, known ? known.value : null, spec.cmp, spec.expect, spec.expectText, spec.tol, known ? known.from : "never measured");
  }
  const box = readBox(host, spec);
  const prop = spec.prop ?? "width";
  const label = `${spec.target ? host.selectorOf(spec.target) : spec.region ?? "(none)"}.${prop}`;
  return judged(host, label, box ? propOf(box, prop, host.rtl) : null, spec.cmp, spec.expect, spec.expectText, spec.tol, box ? box.from : describeSource(host, spec));
};

export const storeCheckOnce = (host: GeometryHost, spec: StoreSpec): GeometryCheck => {
  const read = readStoreOnce(host.app, spec.store, spec.path);
  return judged(host, `store ${spec.store} ${spec.path}`, read.value, spec.cmp, spec.expect, spec.expectText, spec.tol, read.from);
};

export const dragByOf = (host: GeometryHost, dx: Expr): number | null => evalExpr(dx, lookupIn(host));
