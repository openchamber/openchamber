import { direction } from "../../../lib/i18n";
import { definePageComponent } from "../components";
import type { PageEvent, PageRect, Value } from "../dom";
import { isList, isNumber } from "../guards";
import { lacks } from "../lacks";
import type { PageProps } from "../seam";
import { type ControlKit, isInside } from "./kit";
import { type Steps, steps } from "./steps";

const SLIDER = new Set([
  "value", "defaultValue", "min", "max", "step", "scale", "axis", "accessibilityLabel", "startAccessibilityLabel", "onChange", "onChangeEnd", "renderThumb",
  "trackClass", "trackStyle", "indicatorClass", "indicatorStyle", "rangeClass", "rangeStyle", "thumbClass", "thumbStyle",
]);

const mirrored = () => direction() === "rtl";

export const shareAcross = (event: PageEvent, box: PageRect): number => {
  const share = (event.clientX - box.left) / box.width;
  return mirrored() ? 1 - share : share;
};

export const placeAcross = (share: number): string => `${(mirrored() ? 1 - share : share) * 100}%`;

function moved({ key }: PageEvent, range: Steps, value: number): number | undefined {
  const [back, on] = mirrored() ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"];
  if (key === on || key === "ArrowUp") return range.move(value, 1);
  if (key === back || key === "ArrowDown") return range.move(value, -1);
  if (key === "PageUp") return range.page(value, 1);
  if (key === "PageDown") return range.page(value, -1);
  if (key === "Home") return range.min;
  if (key === "End") return range.max;
  return undefined;
}

function noteLacks(props: PageProps): void {
  if (props.axis === "vertical") lacks("a vertical slider");
  if (props.scale === "logarithmic") lacks("a logarithmic slider");
  if (props.renderThumb) lacks("a slider's renderThumb");
  if (isList(props.value) || isList(props.defaultValue)) lacks("a slider of a range");
}

function slider(kit: ControlKit, props: PageProps): Value {
  const { signal, computed, renderEffect, untracked } = kit.seam.reactive;
  untracked(() => noteLacks(props));
  const number = (name: string, fallback: number) => {
    const value = props[name];
    return isNumber(value) ? value : fallback;
  };
  const disabled = () => props.disabled === true;
  const range = computed(() => steps(number("min", 0), number("max", 100), number("step", 1)));
  const own = signal(untracked(() => number("defaultValue", 0)));
  const dragged = signal<number | null>(null);
  const shown = computed(() => range().clamp(dragged() ?? number("value", own())));

  const root = kit.control(props, SLIDER, {});
  const track = kit.part(props, "track", "group");
  const rail = kit.part(props, "indicator");
  const filled = kit.part(props, "range", "pointer-events-none absolute inset-y-0");
  const thumb = kit.part(props, "thumb", "group absolute");
  root.appendChild(track);
  track.appendChild(rail);
  rail.appendChild(filled);
  rail.appendChild(thumb);
  kit.fill(root, props);

  thumb.style.top = "50%";
  thumb.style.translate = "-50% -50%";
  renderEffect(() => {
    const share = range().fraction(shown());
    thumb.style.left = placeAcross(share);
    filled.style.left = mirrored() ? placeAcross(share) : "0";
    filled.style.right = mirrored() ? "0" : `${(1 - share) * 100}%`;
  });
  renderEffect(() => {
    kit.prop(thumb, "disabled", disabled());
    kit.prop(thumb, "focusable", !disabled());
  });
  for (const target of [track, rail, filled]) kit.attributes(target, { "data-off": disabled });
  kit.attributes(thumb, {
    role: () => "slider",
    "aria-label": () => props.accessibilityLabel,
    "aria-orientation": () => "horizontal",
    "aria-valuemin": () => range().min,
    "aria-valuemax": () => range().max,
    "aria-valuenow": shown,
    "aria-valuetext": () => range().format(shown()),
    "data-dragging": () => dragged() !== null,
  });

  const request = (value: number) => {
    if (props.value === undefined) own.set(value);
    kit.emit(root, props, "onChange", { value });
  };
  kit.keys(thumb, (event) => {
    if (disabled()) return false;
    const now = shown();
    const next = moved(event, range(), now);
    if (next === undefined) return false;
    if (next !== now) {
      request(next);
      kit.emit(root, props, "onChangeEnd", { value: next });
    }
    return true;
  });
  kit.drags(track, thumb, (event) => {
    const box = rail.getBoundingClientRect();
    if (disabled() || box.width <= 0) return undefined;
    const onThumb = isInside(event.target, thumb);
    const pressed = shareAcross(event, box);
    const from = onThumb ? range().fraction(shown()) : pressed;
    let changed = !onThumb;
    let held = shown();
    dragged.set(held);
    const to = (share: number) => {
      const next = range().snap(range().at(share));
      if (next === held) return;
      held = next;
      dragged.set(next);
      request(next);
    };
    if (!onThumb) to(pressed);
    return {
      move(next) {
        changed = true;
        to(from + shareAcross(next, box) - pressed);
      },
      end() {
        dragged.set(null);
        if (changed) kit.emit(root, props, "onChangeEnd", { value: held });
      },
    };
  });
  return root;
}

export function defineSlider(kit: ControlKit): void {
  definePageComponent("Slider", (props) => slider(kit, props));
}
