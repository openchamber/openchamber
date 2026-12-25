import { openUrl } from "nsh";

import { definePageComponent } from "../components";
import type { Handler, PageEvent, Value } from "../dom";
import { fieldsOf, isWords } from "../guards";
import { lacks } from "../lacks";
import type { PageProps } from "../seam";
import { defineColorParts } from "./color";
import { defineDropZone } from "./drop-zone";
import { type ControlHost, type ControlKit, createKit } from "./kit";
import { defineSlider } from "./slider";
import { defineTabs } from "./tabs";

const CHECKBOX = new Set(["checked", "indeterminate", "invalid", "indicator", "indicatorClass", "indicatorStyle", "onChange"]);
const RADIO = new Set(["checked", "onChange"]);
const BUTTON = new Set(["selected", "busy", "expanded", "hasPopup"]);
const LINK = new Set(["href", "title", "openWith", "current", "onOpen"]);
const COLLAPSIBLE = new Set(["open", "content", "reveal", "revealSpring"]);
const WITH_SCHEME = /^[a-z][a-z\d+.-]*:/i;
const BROWSER_OPENS = /^(https?|mailto|tel):/i;

const withModifier = ({ altKey, ctrlKey, metaKey, shiftKey }: PageEvent) => altKey || ctrlKey || metaKey || shiftKey;

function checkbox(kit: ControlKit, props: PageProps): Value {
  const mixed = () => props.indeterminate === true;
  const checked = () => props.checked === true;
  const press = kit.handler(() => kit.emit(box, props, "onChange", { checked: mixed() || !checked() }));
  const box = kit.control(props, CHECKBOX, {
    role: () => props.role ?? "checkbox",
    accessibilityState: () => ({ checked: mixed() ? "mixed" : checked(), invalid: props.invalid === true }),
    onPress: () => press,
  });
  const indicator = kit.part(props, "indicator");
  kit.attributes(indicator, {
    "data-checked": () => checked() && !mixed(),
    "data-indeterminate": mixed,
    "data-off": () => props.disabled === true,
  });
  kit.fill(indicator, props, "indicator");
  box.appendChild(indicator);
  kit.fill(box, props);
  return box;
}

function radio(kit: ControlKit, props: PageProps): Value {
  const checked = () => props.checked === true;
  const press = kit.handler(() => { if (!checked()) kit.emit(option, props, "onChange", { checked: true }); });
  const option = kit.control(props, RADIO, {
    role: () => "radio",
    accessibilityState: () => ({ checked: checked() }),
    onPress: () => press,
  });
  kit.fill(option, props);
  return option;
}

function button(kit: ControlKit, props: PageProps): Value {
  const made = kit.control(props, BUTTON, {
    role: () => props.role ?? "button",
    accessibilityState: () => ({ selected: props.selected === true || undefined, expanded: props.expanded }),
    onPress: () => props.onPress ?? kit.idle,
  });
  kit.attributes(made, { "aria-busy": () => props.busy === true, "aria-haspopup": () => props.hasPopup === true });
  kit.fill(made, props);
  return made;
}

function link(kit: ControlKit, props: PageProps): Value {
  const href = () => isWords(props.href) ? String(props.href) : undefined;
  const address = () => {
    const target = href();
    return props.disabled !== true && target !== undefined && BROWSER_OPENS.test(target) ? target : undefined;
  };
  const press: Handler = (payload) => {
    const { modifiers, clickCount } = fieldsOf(payload);
    if (address() && Number(clickCount) > 0 && Object.values(fieldsOf(modifiers)).includes(true)) return;
    const target = href();
    if (target !== undefined) {
      kit.emit(made, props, "onOpen", { href: target });
      if (props.openWith !== "app" && WITH_SCHEME.test(target)) void openUrl(target).catch(() => {});
    }
    kit.emit(made, props, "onPress", {});
  };
  const made = kit.control(props, LINK, {
    class: () => props.disabled === true ? props.class : `cursor-pointer ${props.class ?? ""}`,
    role: () => "link",
    onPress: () => press,
  }, "link");
  made.addEventListener("click", (event) => { if (!withModifier(event)) event.preventDefault(); });
  kit.attributes(made, {
    href: address,
    target: () => address() && "_blank",
    rel: () => address() && "noopener noreferrer",
    "aria-current": () => props.current === true ? "page" : null,
    title: () => props.disabled === true ? null : [props.title, href()].filter(isWords).join("\n") || null,
  });
  kit.fill(made, props);
  return made;
}

function collapsible(kit: ControlKit, props: PageProps): Value {
  const { signal, computed, renderEffect } = kit.seam.reactive;
  const made = kit.control(props, COLLAPSIBLE, {});
  if (props.reveal === true) lacks("a collapsible's reveal");
  kit.fill(made, props);
  const opened = signal(false);
  renderEffect(() => { if (props.open === true) opened.set(true); });
  const content = computed(() => opened() ? props.content : null);
  kit.insert(made, () => props.open === true ? content() : null);
  return made;
}

export function defineControls(host: ControlHost): void {
  const kit = createKit(host);
  definePageComponent("Checkbox", (props) => checkbox(kit, props));
  definePageComponent("Radio", (props) => radio(kit, props));
  definePageComponent("Button", (props) => button(kit, props));
  definePageComponent("Link", (props) => link(kit, props));
  definePageComponent("Collapsible", (props) => collapsible(kit, props));
  defineSlider(kit);
  defineTabs(kit);
  defineColorParts(kit);
  defineDropZone(kit);
}
