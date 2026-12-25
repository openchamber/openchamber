import { context } from "nsh";

import { direction } from "../../../lib/i18n";
import { definePageComponent } from "../components";
import type { PageElement, PageEvent, Value } from "../dom";
import { fieldsOf, isWords } from "../guards";
import { lacks } from "../lacks";
import type { PageProps } from "../seam";
import { fromHex, type Hsb, hue, toHex } from "./hsb";
import { type ControlKit, isInside } from "./kit";
import { placeAcross, shareAcross } from "./slider";

type Picker = { color(): Hsb; disabled(): boolean; set(next: Hsb): void; end(): void };

const PickerContext = context<Picker | null>(null);
const PICKER = new Set(["value", "defaultValue", "format", "onChange", "onChangeEnd"]);
const PARTS = ["accessibilityLabel", "thumbClass", "thumbStyle", "fillThumb"];
const AREA = new Set([...PARTS, "panelClass", "panelStyle"]);
const HUE = new Set([...PARTS, "colorSpace", "channel", "axis", "trackClass", "trackStyle"]);
const FIELD = new Set(["channel", "colorSpace", "format", "disabled"]);
const BLACK: Hsb = { hue: 0, saturation: 0, brightness: 0 };
const FULL_TURN = 360;
const HUES = `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 360].map(hue).join(", ")})`;

const within = (value: number, most: number) => Math.round(Math.min(most, Math.max(0, value)));
const share = (value: number) => Math.min(1, Math.max(0, value));

function picker(kit: ControlKit, props: PageProps): Value {
  const { signal, renderEffect, untracked } = kit.seam.reactive;
  if (untracked(() => props.format ?? "hex") !== "hex") lacks("a color picker's format other than hex");
  const color = signal(untracked(() => fromHex(String(props.value ?? props.defaultValue ?? "")) ?? BLACK));
  renderEffect(() => {
    const { value } = props;
    if (!isWords(value)) return;
    const now = untracked(color);
    const next = fromHex(String(value), now);
    if (!next) lacks("a color picker's value other than hex");
    else if (toHex(next) !== toHex(now)) color.set(next);
  });
  const root = kit.control(props, PICKER, {});
  const report = (name: string) => {
    const formatted = toHex(untracked(color));
    kit.emit(root, props, name, { value: formatted, formatted });
  };
  const shared: Picker = {
    color,
    disabled: () => props.disabled === true,
    set(next) {
      const now = untracked(color);
      if (next.hue === now.hue && next.saturation === now.saturation && next.brightness === now.brightness) return;
      color.set(next);
      report("onChange");
    },
    end: () => report("onChangeEnd"),
  };
  PickerContext.Provider({ value: shared, get children() { kit.fill(root, props); return null; } });
  return root;
}

function around(part: string): Picker | null {
  const found = PickerContext();
  if (!found) lacks(`${part} outside a ColorPicker`);
  return found;
}

function thumbOf(kit: ControlKit, props: PageProps, { color }: Picker, disabled: () => boolean): PageElement {
  const thumb = kit.part(props, "thumb", "absolute");
  thumb.style.translate = "-50% -50%";
  kit.seam.reactive.renderEffect(() => {
    kit.prop(thumb, "disabled", disabled());
    kit.prop(thumb, "focusable", !disabled());
    if (props.fillThumb === true) thumb.style.backgroundColor = toHex(color());
  });
  kit.attributes(thumb, { role: () => "slider", "aria-label": () => props.accessibilityLabel });
  return thumb;
}

function across({ key, shiftKey }: PageEvent): number {
  const step = shiftKey ? 10 : 1;
  const on = direction() === "rtl" ? "ArrowLeft" : "ArrowRight";
  return key === on ? step : key === "ArrowLeft" || key === "ArrowRight" ? -step : 0;
}

function up({ key, shiftKey }: PageEvent): number {
  const step = shiftKey ? 10 : 1;
  if (key === "ArrowUp") return step;
  if (key === "ArrowDown") return -step;
  return key === "PageUp" ? 10 : key === "PageDown" ? -10 : 0;
}

function area(kit: ControlKit, props: PageProps): Value {
  const shared = around("ColorArea");
  if (!shared) return null;
  const { color, set, end } = shared;
  const disabled = () => props.disabled === true || shared.disabled();
  const root = kit.control(props, AREA, { disabled });
  const panel = kit.part(props, "panel", "pointer-events-none absolute inset-0 overflow-hidden");
  const thumb = thumbOf(kit, props, shared, disabled);
  root.appendChild(panel);
  root.appendChild(thumb);
  kit.seam.reactive.renderEffect(() => {
    const { hue: degrees, saturation, brightness } = color();
    const side = direction() === "rtl" ? "left" : "right";
    panel.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to ${side}, #fff, transparent), ${hue(degrees)}`;
    thumb.style.left = placeAcross(saturation / 100);
    thumb.style.top = `${100 - brightness}%`;
  });
  kit.attributes(thumb, {
    "aria-valuemin": () => 0,
    "aria-valuemax": () => 100,
    "aria-valuenow": () => Math.round(color().brightness),
    "aria-valuetext": () => toHex(color()),
  });
  kit.keys(thumb, (event) => {
    const [x, y] = [across(event), up(event)];
    if (disabled() || (x === 0 && y === 0)) return false;
    const now = color();
    set({ hue: now.hue, saturation: within(now.saturation + x, 100), brightness: within(now.brightness + y, 100) });
    end();
    return true;
  });
  kit.drags(root, thumb, (event) => {
    const box = root.getBoundingClientRect();
    if (disabled() || box.width <= 0 || box.height <= 0) return undefined;
    const move = (at: PageEvent) => set({
      hue: color().hue,
      saturation: within(shareAcross(at, box) * 100, 100),
      brightness: within(100 - (at.clientY - box.top) / box.height * 100, 100),
    });
    move(event);
    return { move, end };
  }, "none");
  return root;
}

function hueSlider(kit: ControlKit, props: PageProps): Value {
  const shared = around("ColorSlider");
  if (!shared) return null;
  if ((props.channel ?? "hue") !== "hue" || props.axis === "vertical") lacks("a color slider other than a horizontal hue");
  const { color, set, end } = shared;
  const disabled = () => props.disabled === true || shared.disabled();
  const root = kit.control(props, HUE, { disabled });
  const rail = kit.element("view");
  const track = kit.part(props, "track", "pointer-events-none overflow-hidden");
  const thumb = thumbOf(kit, props, shared, disabled);
  root.appendChild(rail);
  rail.appendChild(track);
  rail.appendChild(thumb);
  thumb.style.top = "50%";
  kit.seam.reactive.renderEffect(() => {
    track.style.background = direction() === "rtl" ? HUES.replace("to right", "to left") : HUES;
    thumb.style.left = placeAcross(color().hue / FULL_TURN);
  });
  kit.attributes(thumb, {
    "aria-orientation": () => "horizontal",
    "aria-valuemin": () => 0,
    "aria-valuemax": () => FULL_TURN,
    "aria-valuenow": () => Math.round(color().hue),
  });
  const turn = (degrees: number) => set({ ...color(), hue: within(degrees, FULL_TURN) });
  kit.keys(thumb, (event) => {
    const by = across(event) || up(event);
    if (disabled() || (by === 0 && event.key !== "Home" && event.key !== "End")) return false;
    turn(event.key === "Home" ? 0 : event.key === "End" ? FULL_TURN : color().hue + by);
    end();
    return true;
  });
  kit.drags(root, thumb, (event) => {
    const box = rail.getBoundingClientRect();
    if (disabled() || box.width <= 0) return undefined;
    const pressed = shareAcross(event, box);
    const onThumb = isInside(event.target, thumb);
    const from = onThumb ? color().hue / FULL_TURN : pressed;
    if (!onThumb) turn(share(pressed) * FULL_TURN);
    return { move: (at) => turn(share(from + shareAcross(at, box) - pressed) * FULL_TURN), end };
  });
  return root;
}

function field(kit: ControlKit, props: PageProps): Value {
  const shared = around("ColorField");
  if (!shared) return null;
  if (props.channel) lacks("a color field of one channel");
  const { signal, untracked } = kit.seam.reactive;
  const draft = signal<string | null>(null);
  const disabled = () => props.disabled === true || shared.disabled();
  const typed = (payload: Value) => draft.set(String(fieldsOf(payload).value ?? ""));
  const commit = kit.handler(() => {
    const text = untracked(draft);
    if (text === null) return;
    draft.set(null);
    const next = fromHex(text, shared.color());
    if (next) shared.set(next);
    shared.end();
  });
  const made = kit.control(props, FIELD, {
    value: () => draft() ?? toHex(shared.color()),
    disabled,
    onChange: () => typed,
    onBlur: () => commit,
  }, "input");
  kit.keys(made, ({ key }) => {
    if (key === "Enter") commit(null);
    return key === "Enter";
  });
  return made;
}

export function defineColorParts(kit: ControlKit): void {
  definePageComponent("ColorPicker", (props) => picker(kit, props));
  definePageComponent("ColorArea", (props) => area(kit, props));
  definePageComponent("ColorSlider", (props) => hueSlider(kit, props));
  definePageComponent("ColorField", (props) => field(kit, props));
}
