import type { InputRef } from "nsh";

import type { Handler, PageElement, PageNode, Value, Values } from "../dom";
import { updateStop } from "../focus";
import { fieldsOf, isHandler, isRecord, isSettable } from "../guards";
import { NO_HANDLERS } from "../handlers";
import type { PieceKit } from "../piece";
import type { PageProps } from "../seam";
import { nameRef, viewRef } from "../view-ref";
import { decorationsOf } from "./decorated-input";


const CONFIG = new Set([
  "multiline", "masked", "keyboardType", "returnKeyType", "autoCapitalize", "autoCorrect", "autoComplete", "readonly", "disabled", "maxLength",
  "placeholder", "submitBehavior", "pasteBehavior", "pasteMaxSize", "selectTextOnFocus", "scrollbar",
]);
const EVENTS = new Set([
  "onChange", "onSubmit", "onSelectionChange", "onPaste", "onCaretMove", "onKeyPress", "onCompositionChange", "onContentSizeChange",
  "onDecorationPress", "onDecorationHover", "onFocus", "onBlur",
]);
const OWN = new Set([...CONFIG, ...EVENTS, "value", "defaultValue", "decorations", "ref", "caret", "caretScale", "autoFocus", "children"]);
const APP_NAMES = new Map([["onChangeText", "onChange"], ["onSubmitEditing", "onSubmit"]]);
const RESIZES = ["value", "class", "style", "onContentSizeChange"];

const ownDirection = (props: Values): Value => fieldsOf(props.style).writingDirection ?? "auto";

const orElse = (value: Value, otherwise: Value): Value => value ?? otherwise;

function configOf(props: Values): Values {
  const multiline = props.multiline === true;
  return {
    multiline,
    secure: props.masked === true,
    placeholder: props.placeholder == null ? "" : String(props.placeholder),
    keyboard: orElse(props.keyboardType, "default"),
    returnKey: orElse(props.returnKeyType, "default"),
    submit: orElse(props.submitBehavior, multiline ? "newline" : "blurAndSubmit"),
    autoCapitalize: orElse(props.autoCapitalize, "sentences"),
    autoCorrect: props.autoCorrect !== false,
    autoComplete: props.autoComplete,
    editable: props.readonly !== true && props.disabled !== true,
    maxLength: props.maxLength,
    pasteInserts: props.pasteBehavior !== "report",
    pasteMaxSize: props.pasteMaxSize,
    selectTextOnFocus: props.selectTextOnFocus === true,
    noIndicator: props.scrollbar === false || isRecord(props.scrollbar),
    direction: ownDirection(props),
  };
}

type Mirror = { mirror: PageElement; words: PageNode };

export function createInput(tools: PieceKit): () => PageElement {
  const { seam } = tools;
  const { reactive, engine } = seam;
  const giveRef = (value: Value, ref: InputRef) => {
    if (isHandler(value)) reactive.untracked(() => engine.isSignal(value) && isSettable(value) ? value.set(ref) : value(ref));
  };
  const document = seam.root.ownerDocument;
  const window = document.defaultView;
  const grows = window.CSS.supports("field-sizing", "content");

  const px = (length: string) => Number.parseFloat(length) || 0;

  const editorSize = (field: PageElement) => {
    const { paddingTop, paddingLeft, paddingRight, lineHeight } = window.getComputedStyle(field);
    const range = document.createRange();
    range.selectNodeContents(field);
    const rects = [...range.getClientRects()];
    const top = field.getBoundingClientRect().top + px(paddingTop) - field.scrollTop;
    const line = px(lineHeight) || Math.max(0, ...rects.map(({ height }) => height));
    const bottom = Math.max(top, ...rects.map((rect) => rect.top + rect.height));
    return { width: field.clientWidth - px(paddingLeft) - px(paddingRight), height: Math.max(1, Math.ceil((bottom - top - 1) / line)) * line };
  };

  const areaSize = (field: PageElement, { mirror, words }: Mirror) => {
    const { paddingLeft, paddingRight } = window.getComputedStyle(field);
    const width = field.clientWidth - px(paddingLeft) - px(paddingRight);
    const text = field.value === "" || field.value.endsWith("\n") ? `${field.value}\u200b` : field.value;
    if (mirror.className !== field.className) mirror.className = field.className;
    mirror.setAttribute("style", field.getAttribute("style") ?? "");
    Object.assign(mirror.style, {
      position: "absolute", visibility: "hidden", pointerEvents: "none", boxSizing: "content-box", width: `${width}px`,
      height: "auto", minHeight: "0", maxHeight: "none", padding: "0", border: "0", whiteSpace: "pre-wrap", overflowWrap: "break-word",
    });
    if (words.data !== text) words.data = text;
    return { width, height: mirror.getBoundingClientRect().height };
  };

  return () => {
    const holder = tools.make("input");
    holder.className = "pg-f";
    const { owner } = holder.$page!;
    let props: Values = {};
    let collected: Values | undefined;
    let current: PageElement | undefined;
    let copy: Mirror | undefined;
    let measured: { width: number; height: number } | undefined;
    let updating = false;
    let released = false;
    let delivering = 0;
    const waiting: (() => void)[] = [];

    const apply = (act: () => void) => {
      if (delivering === 0 && waiting.length === 0) return act();
      if (waiting.push(act) > 1) return;
      void Promise.resolve().then(() => {
        for (; waiting.length > 0; waiting.shift()) if (!released) waiting[0]!();
      });
    };
    const inline = () => props.multiline === true && props.masked !== true && props.decorations != null;
    const deliver = (name: string, payload: Value) => {
      const handler = props[name];
      if (released || !current || !isHandler(handler)) return;
      delivering += 1;
      try {
        tools.run(current, handler, payload);
      } finally {
        delivering -= 1;
      }
    };
    const tell = (name: string, payload: Value) => {
      if (updating) void Promise.resolve().then(() => deliver(name, payload));
      else deliver(name, payload);
    };
    const onPage = (bounds: Values, field: PageElement): Values => {
      const { x, y } = fieldsOf(bounds.origin);
      const box = field.getBoundingClientRect();
      const page = seam.root.getBoundingClientRect();
      return { origin: { x: box.left - page.left + Number(x), y: box.top - page.top + Number(y) }, size: bounds.size };
    };
    const createMirror = (): Mirror => {
      const mirror = document.createElement("div");
      const words = document.createTextNode("");
      mirror.setAttribute("aria-hidden", "true");
      mirror.appendChild(words);
      holder.appendChild(mirror);
      return { mirror, words };
    };
    const grow = () => {
      const field = current;
      if (!field?.isConnected || field.offsetWidth === 0 || props.multiline !== true) return;
      const heard = isHandler(props.onContentSizeChange);
      if (!heard && (grows || inline())) return;
      const size = inline() ? editorSize(field) : areaSize(field, copy ??= createMirror());
      if (!grows) field.rows = Math.max(1, Math.round(size.height / px(window.getComputedStyle(field).lineHeight)) || 1);
      if (!heard || (measured?.width === size.width && measured.height === size.height)) return;
      measured = size;
      tell("onContentSizeChange", { size });
    };
    const report = (name: string, payload: Value) => {
      const fields = fieldsOf(payload);
      if (name === "onChangeText") {
        tell("onChange", { value: fields.text, text: fields.text });
        grow();
      } else if (isRecord(fields.bounds) && current) tell(name, { ...fields, pageBounds: onPage(fields.bounds, current) });
      else tell(APP_NAMES.get(name) ?? name, payload ?? {});
    };
    const dress = (field: PageElement) => {
      const facts = field.$page!;
      const base = ["nsh-field pg-in", inline() ? "nsh-inline-editor" : "", props.scrollbar === false || isRecord(props.scrollbar) ? "nsh-noindicator" : ""].filter(Boolean).join(" ");
      if (facts.base === base) return;
      facts.base = base;
      facts.class = undefined;
      tools.prop(field, "class", props.class ?? "");
    };
    const mark = (field: PageElement) => {
      const disabled = props.disabled === true;
      field.disabled = disabled;
      for (const [name, value] of [["aria-disabled", "true"], ["data-off", ""]] as const) {
        if (disabled) field.setAttribute(name, value);
        else field.removeAttribute(name);
      }
      if (inline() && props.readonly === true && !disabled) field.tabIndex = 0;
      else field.removeAttribute("tabindex");
      updateStop(field);
      field.style.caretColor = props.caret === false ? "transparent" : "";
    };
    const place = (field: PageElement) => {
      current = field;
      field.$page = { tag: "input", owner, handlers: NO_HANDLERS, sized: new Set([grow]) };
      holder.appendChild(field);
      dress(field);
      if (inline()) {
        field.setAttribute("role", "textbox");
        field.setAttribute("aria-multiline", "true");
      }
      for (const name of Object.keys(props)) if (!OWN.has(name)) tools.prop(field, name, props[name]);
      mark(field);
      if (props.multiline === true) tools.observe(field);
      nameRef(ref, field);
    };
    const field = seam.field(place, report, (name) => isHandler(props[APP_NAMES.get(name) ?? name]));

    const whenShown = (act: () => void) => {
      settle();
      if (current?.isConnected) return act();
      void Promise.resolve().then(() => {
        if (released) return;
        if (current?.isConnected) act();
        else requestAnimationFrame(() => { if (!released) act(); });
      });
    };
    const view = () => {
      settle();
      return viewRef(current!, seam);
    };
    const command = (name: string, ...args: (string | number)[]) => apply(() => {
      settle();
      field.command(name, ...args);
    });
    const ref: InputRef = {
      focus: () => whenShown(() => command("focus")),
      blur: () => command("blur"),
      setSelection: (start, end = start) => command("setSelection", start, end),
      selectAll: () => apply(() => field.command("setSelection", 0, current!.value.length)),
      insertText: (text) => command("insertText", text),
      commitComposition: () => command("commitComposition"),
      clearSelection: () => view().clearSelection(),
      measure: () => view().measure(),
      reveal: (options) => view().reveal(options),
      animateLayout: (options) => view().animateLayout(options),
    };

    holder.$page!.ref = ref;

    const write = (text: string) => {
      if (current!.value === text && waiting.length === 0) field.value(text);
      else apply(() => {
        field.value(text);
        grow();
      });
    };
    const update = (next: Values) => {
      const before = props;
      const first = !current;
      props = next;
      const changed = new Set([...Object.keys(before), ...Object.keys(next)].filter((name) => before[name] !== next[name]));
      const drawn = current;
      if (first || [...changed].some((name) => CONFIG.has(name)) || ownDirection(before) !== ownDirection(next)) {
        field.config(configOf(next), inline());
        dress(current!);
      }
      if (drawn === current) for (const name of changed) if (!OWN.has(name)) tools.prop(current!, name, next[name]);
      mark(current!);
      if (changed.has("value") && next.value != null) write(String(next.value));
      else if (first && next.defaultValue != null) write(String(next.defaultValue));
      if (changed.has("decorations") && inline()) apply(() => {
        field.decorations(decorationsOf(next.decorations));
        grow();
      });
      if (changed.has("ref")) giveRef(next.ref, ref);
      if (first && next.autoFocus === true) ref.focus();
      if (RESIZES.some((name) => changed.has(name))) grow();
    };
    const change = (next: Values) => {
      updating = true;
      try {
        reactive.untracked(() => update(next));
      } finally {
        updating = false;
      }
    };
    const settle = () => {
      if (!current && !released) change(collected ?? {});
    };
    holder.$page!.spread = (given: PageProps) => {
      let held: Values = {};
      reactive.renderEffect(() => {
        const next: Values = {};
        for (const name of Object.keys(given)) if (name !== "children") next[name] = given[name];
        const changed: Values = {};
        for (const name of new Set([...Object.keys(held), ...Object.keys(next)])) if (held[name] !== next[name]) changed[name] = next[name];
        held = next;
        change({ ...(current ? props : collected), ...changed });
      });
    };
    holder.$page!.set = (name, value) => {
      if (current) return change({ ...props, [name]: value });
      if (!collected) void Promise.resolve().then(settle);
      collected = { ...collected, [name]: value };
    };
    holder.$page!.settle = settle;
    reactive.cleanup(() => {
      released = true;
      field.release();
    });
    return holder;
  };
}
