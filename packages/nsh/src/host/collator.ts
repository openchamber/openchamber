// Intl.Collator backed by the platform's collator (openchamber-native
// `Collation`: Core Foundation, CompareStringEx or the system ICU), so a sort
// orders as Chromium's does. QuickJS has no ICU: its localeCompare compares
// code units (`A B Z _x a b` where a browser gives `_x a A b B`) and ignores
// `numeric`, and NSH's Intl has no Collator.
//
// What the platform collator takes: the locale, `sensitivity` and `numeric`,
// which is everything packages/ui passes. Other options (`usage: "search"`,
// `caseFirst`, `ignorePunctuation`, a non-default `collation`) are read and
// reported as a browser does, and such a collator compares as
// String.prototype.localeCompare does without arguments. Without the native
// collator (a platform without one, an older native build) Intl.Collator is
// defined only where the engine has none, and compares the same way.
//
// String.prototype.localeCompare is not touched here: hardening freezes
// String.prototype, so the runtime replaces it before that
// (patches/nsh-js-locale-compare-hook.patch), and openchamber-native gives
// it the same platform collator (`collation::register`).

import * as native from "openchamber-native";

type NativeCollation = {
  open(locale: string, sensitivity: string, numeric: boolean): number;
  compare(handle: number, a: string, b: string): number;
};

type Sensitivity = "base" | "accent" | "case" | "variant";
type Usage = "sort" | "search";
type CaseFirst = "upper" | "lower" | "false";

type Resolved = {
  locale: string;
  usage: Usage;
  sensitivity: Sensitivity;
  ignorePunctuation: boolean;
  collation: string;
  numeric: boolean;
  caseFirst: CaseFirst;
};

const engineLocaleCompare = String.prototype.localeCompare;
const engineCompare = (a: string, b: string) => Math.sign(engineLocaleCompare.call(a, b, undefined, undefined));

const exported: NativeCollation | undefined = native.Collation;
const collation = typeof exported?.open === "function" && typeof exported.compare === "function" ? exported : undefined;

/** ECMA-262 ToString: a Symbol throws, as in a browser. */
const toText = (value: unknown): string => {
  if (typeof value === "symbol") throw new TypeError("Cannot convert a Symbol value to a string");
  return String(value);
};

const tagSubtag = (part: string, index: number, afterSingleton: boolean) => {
  if (index === 0 || afterSingleton) return part.toLowerCase();
  if (part.length === 4 && /^[a-z]+$/i.test(part)) return part[0].toUpperCase() + part.slice(1).toLowerCase();
  if (part.length === 2) return part.toUpperCase();
  return part.toLowerCase();
};

const WELL_FORMED = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?(?:-(?:[a-z\d]{5,8}|\d[a-z\d]{3}))*(?:-[a-wyz\d](?:-[a-z\d]{2,8})+)*(?:-x(?:-[a-z\d]{1,8})+)?$/i;

/** A well-formed BCP 47 tag in its canonical case; RangeError otherwise, as a browser throws. */
const canonicalTag = (tag: string): string => {
  if (!WELL_FORMED.test(tag)) throw new RangeError("Incorrect locale information provided");
  let afterSingleton = false;
  return tag
    .split("-")
    .map((part, index) => {
      const written = tagSubtag(part, index, afterSingleton);
      if (index > 0 && part.length === 1) afterSingleton = true;
      return written;
    })
    .join("-");
};

/** ECMA-402 CanonicalizeLocaleList. */
const localeList = (locales: unknown): string[] => {
  if (locales === undefined) return [];
  if (typeof locales === "string") return [canonicalTag(locales)];
  if (locales === null) throw new TypeError("Cannot convert undefined or null to object");
  // SAFETY: Object() of a non-null value is an object; CanonicalizeLocaleList reads it as array-like.
  const list = Object(locales) as ArrayLike<unknown>;
  const seen: string[] = [];
  for (let index = 0; index < list.length >>> 0; index++) {
    if (!(index in list)) continue;
    const value = list[index];
    if (typeof value !== "string" && (typeof value !== "object" || value === null)) throw new TypeError("Language ID should be string or object.");
    const tag = canonicalTag(toText(value));
    if (!seen.includes(tag)) seen.push(tag);
  }
  return seen;
};

/** The locale a collator gets when none is asked for: the browser's `navigator.language`. */
const defaultLocale = (): string => {
  const language = globalThis.navigator?.language;
  try {
    return typeof language === "string" && language ? canonicalTag(language.replace(/_/g, "-")) : "en-US";
  } catch {
    return "en-US";
  }
};

/** The tag without its Unicode extension, and that extension's `kn`, `kf` and `co` keys. */
const splitExtension = (tag: string): { base: string; keys: Map<string, string> } => {
  const parts = tag.split("-");
  const start = parts.indexOf("u");
  const keys = new Map<string, string>();
  if (start < 1) return { base: tag, keys };
  let end = start + 1;
  let key = "";
  for (; end < parts.length && parts[end].length > 1; end++) {
    if (parts[end].length === 2) {
      key = parts[end];
      keys.set(key, "true");
    } else if (key) keys.set(key, keys.get(key) === "true" ? parts[end] : `${keys.get(key)}-${parts[end]}`);
  }
  return { base: [...parts.slice(0, start), ...parts.slice(end)].join("-"), keys };
};

const readString = (options: Record<string, unknown>, name: string): string | undefined => {
  const value = options[name];
  return value === undefined ? undefined : toText(value);
};

const readChoice = <T extends string>(options: Record<string, unknown>, name: string, allowed: readonly T[]): T | undefined => {
  const text = readString(options, name);
  if (text === undefined) return undefined;
  const choice = allowed.find((item) => item === text);
  if (choice === undefined) throw new RangeError(`Value ${text} out of range for Intl.Collator options property ${name}`);
  return choice;
};

const readBoolean = (options: Record<string, unknown>, name: string): boolean | undefined => {
  const value = options[name];
  return value === undefined ? undefined : Boolean(value);
};

const COLLATION_TYPE = /^[a-z\d]{3,8}(?:-[a-z\d]{3,8})*$/i;

const resolve = (locales: unknown, options: unknown): Resolved => {
  const requested = localeList(locales);
  if (options === null) throw new TypeError("Cannot convert undefined or null to object");
  // SAFETY: Object() of a non-null value is an object whose properties GetOption reads.
  const read = (options === undefined ? Object.create(null) : Object(options)) as Record<string, unknown>;
  const usage = readChoice(read, "usage", ["sort", "search"] as const) ?? "sort";
  readChoice(read, "localeMatcher", ["lookup", "best fit"] as const);
  const collationOption = readString(read, "collation");
  if (collationOption !== undefined && !COLLATION_TYPE.test(collationOption)) throw new RangeError(`Invalid collation : ${collationOption}`);
  const numericOption = readBoolean(read, "numeric");
  const caseFirstOption = readChoice(read, "caseFirst", ["upper", "lower", "false"] as const);

  const { base, keys } = splitExtension(requested[0] ?? defaultLocale());
  const extension: string[] = [];
  let numeric = numericOption ?? false;
  if (numericOption === undefined && keys.has("kn")) {
    numeric = keys.get("kn") !== "false";
    extension.push(keys.get("kn") === "true" ? "kn" : `kn-${keys.get("kn")}`);
  }
  let caseFirst: CaseFirst = caseFirstOption ?? "false";
  const kf = keys.get("kf");
  if (caseFirstOption === undefined && (kf === "upper" || kf === "lower" || kf === "false")) {
    caseFirst = kf;
    extension.push(`kf-${kf}`);
  }
  const co = collationOption ?? keys.get("co");
  const collationName = co && co !== "standard" && co !== "search" ? co : "default";

  const sensitivity = readChoice(read, "sensitivity", ["base", "accent", "case", "variant"] as const) ?? "variant";
  const ignorePunctuation = readBoolean(read, "ignorePunctuation") ?? false;
  const locale = extension.length > 0 ? `${base}-u-${extension.sort().join("-")}` : base;
  return { locale, usage, sensitivity, ignorePunctuation, collation: collationName, numeric, caseFirst };
};

const handles = new Map<string, number>();

/** The native collator's handle for these options, or 0 where it cannot honor them. */
const nativeHandle = (resolved: Resolved): number => {
  if (!collation || resolved.usage !== "sort" || resolved.ignorePunctuation || resolved.caseFirst !== "false" || resolved.collation !== "default") return 0;
  const base = splitExtension(resolved.locale).base;
  const key = `${base}\u0000${resolved.sensitivity}\u0000${resolved.numeric}`;
  let handle = handles.get(key);
  if (handle === undefined) {
    handle = collation.open(base, resolved.sensitivity, resolved.numeric);
    handles.set(key, handle);
  }
  return handle;
};

const compareWith = (handle: number, a: string, b: string): number => {
  if (a === b) return 0;
  if (handle === 0 || !collation) return engineCompare(a, b);
  return collation.compare(handle, a, b);
};

export class Collator {
  readonly #resolved: Resolved;
  readonly #handle: number;
  #bound: ((x: unknown, y: unknown) => number) | undefined;

  // Rest arguments keep `Intl.Collator.length` 0, as in a browser.
  constructor(...args: unknown[]) {
    const [locales, options] = args;
    this.#resolved = resolve(locales, options);
    this.#handle = nativeHandle(this.#resolved);
  }

  get compare(): (x: unknown, y: unknown) => number {
    if (!(#resolved in this)) throw new TypeError("Method Intl.Collator.prototype.compare called on incompatible receiver");
    const handle = this.#handle;
    this.#bound ??= (x: unknown, y: unknown) => compareWith(handle, toText(x), toText(y));
    return this.#bound;
  }

  resolvedOptions(): Resolved {
    if (!(#resolved in this)) throw new TypeError("Method Intl.Collator.prototype.resolvedOptions called on incompatible receiver");
    return { ...this.#resolved };
  }

  static supportedLocalesOf(locales: unknown, options?: unknown): string[] {
    if (options !== undefined) {
      if (options === null) throw new TypeError("Cannot convert undefined or null to object");
      // SAFETY: Object() of a non-null value is an object whose properties GetOption reads.
      readChoice(Object(options) as Record<string, unknown>, "localeMatcher", ["lookup", "best fit"] as const);
    }
    return localeList(locales);
  }

  get [Symbol.toStringTag](): string {
    return "Intl.Collator";
  }
}

const callable = <C extends new (...args: never[]) => object>(Constructor: C) =>
  new Proxy(Constructor, { apply: (target, _receiver, args: ConstructorParameters<C>) => new target(...args) });

/** Whether the platform collator answers here; false in a page, on Linux without ICU, or with an older native build. */
export const nativeCollation = (): boolean => nativeHandle(resolve(undefined, undefined)) !== 0;

const hasNative = nativeCollation();
if (hasNative || typeof Intl.Collator !== "function") {
  Object.defineProperty(Intl, "Collator", { value: callable(Collator), writable: true, configurable: true, enumerable: false });
}
