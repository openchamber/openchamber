import { useLayoutEffect, useState } from "react";

import { LongVoicePicker } from "@/components/sections/openchamber/LongVoicePicker";
import { I18nProvider } from "@/lib/i18n";

import { longVoicePickerStates } from "../../../src/ui/long-voice-picker.states";
import type { LongVoicePickerState } from "../../../src/ui/long-voice-picker.states";

function tagParts(root: HTMLElement) {
  for (const { id } of longVoicePickerStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const trigger = frame?.querySelector("button");
    if (!trigger) continue;
    trigger.setAttribute("data-testid", `${id}-trigger`);
    trigger.querySelector("span")?.setAttribute("data-testid", `${id}-value`);
  }
  const open = longVoicePickerStates.find(({ id }) => root.querySelector(`[data-testid="${id}-trigger"][aria-expanded="true"]`));
  const popup = root.ownerDocument.querySelector('[data-slot="dropdown-menu-content"]');
  if (!open || !popup) return;
  let portal: Element = popup;
  while (portal.parentElement && portal.parentElement !== root.ownerDocument.body) portal = portal.parentElement;
  if (portal.parentElement === root.ownerDocument.body && portal !== root) root.append(portal);
  popup.setAttribute("data-testid", `${open.id}-menu`);
  popup.querySelector("[cmdk-root]")?.setAttribute("data-testid", `${open.id}-list-root`);
  popup.querySelectorAll('[cmdk-item]').forEach((item) => {
    const value = item.getAttribute("data-value") ?? "";
    item.setAttribute("data-testid", value === "custom" ? `${open.id}-custom` : `${open.id}-list-${value}`);
  });
  popup.querySelector('[cmdk-empty], .py-6')?.setAttribute("data-testid", `${open.id}-list-empty`);
}

function Picker({ state }: { state: LongVoicePickerState }) {
  const { id, width, direction } = state;
  const [value, setValue] = useState(state.props.value);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
      <LongVoicePicker voices={state.props.voices} value={value} triggerRef={() => undefined} onPick={setValue} onPickCustom={() => setValue(null)} />
    </div>
  );
}

function TagParts() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => tagParts(root);
    const observer = new MutationObserver(run);
    run();
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function LongVoicePickerFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {longVoicePickerStates.map((state) => <Picker key={state.id} state={state} />)}
        <TagParts />
      </div>
    </I18nProvider>
  );
}
