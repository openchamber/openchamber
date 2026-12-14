import { useLayoutEffect, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";

import { SidebarTopBar } from "@/components/layout/SidebarTopBar";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as uk } from "@/lib/i18n/messages/uk";

import { sidebarTopBarStates, slotActionClass, slotActionKey, slotLongLabelKey } from "../../../src/ui/sidebar-top-bar.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of sidebarTopBarStates) {
    const bar = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!bar) continue;
    bar.setAttribute("data-testid", id);
    bar.children.item(0)?.setAttribute("data-testid", `${id}-start-inset`);
    bar.children.item(1)?.setAttribute("data-testid", `${id}-controls-inset`);
    const trailing = bar.children.item(2);
    trailing?.setAttribute("data-testid", `${id}-trailing`);
    trailing?.firstElementChild?.setAttribute("data-testid", `${id}-actions`);
  }
}

function SlotAction({ id, disabled }: { id: string; disabled: boolean }) {
  const { t } = useI18n();
  const [pressed, setPressed] = useState(false);
  return (
    <button
      data-testid={id}
      type="button"
      className={`flex ${slotActionClass} ${pressed ? "bg-interactive-selection" : ""}`}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={() => setPressed(!pressed)}
    >
      {t(slotActionKey)}
    </button>
  );
}

function Frame({ id, width, direction, props, action }: (typeof sidebarTopBarStates)[number]) {
  const { t } = useI18n();
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const style: CSSProperties & Record<`--oc-${string}`, string | undefined> = {
    width,
    "--oc-header-height": props.headerHeight === undefined ? undefined : `${props.headerHeight}px`,
    "--oc-titlebar-start-inset": props.titlebarStartInset === undefined ? undefined : `${props.titlebarStartInset}px`,
    "--oc-titlebar-controls-width": props.titlebarControlsWidth === undefined ? undefined : `${Math.round(props.titlebarControlsWidth)}px`,
  };
  return (
    <div className={props.dragEnabled === false ? "oc-menu-open" : undefined} dir={direction} data-testid={`${id}-frame`} style={style}>
      <SidebarTopBar actionsSlotRef={setSlot} />
      {slot && action && createPortal(
        action === "long-label"
          ? <span className="whitespace-nowrap text-[13px] leading-[18px]">{t(slotLongLabelKey)}</span>
          : <SlotAction id={`${id}-action`} disabled={action === "disabled"} />,
        slot,
      )}
    </div>
  );
}

function SidebarTopBarFixtureBody({ scaled }: { scaled: boolean }) {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const root = document.documentElement;
    const size = root.style.fontSize;
    if (scaled) root.style.fontSize = "24px";
    useI18nStore.setState({ locale: "uk", dictionary: uk });
    return () => {
      root.style.fontSize = size;
      useI18nStore.setState({ locale, dictionary });
    };
  }, [scaled]);
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sidebarTopBarStates.map((state) => <Frame key={state.id} {...state} />)}
      </div>
    </I18nProvider>
  );
}

export function SidebarTopBarFixture() {
  const query = new URLSearchParams(location.search);
  return <SidebarTopBarFixtureBody scaled={query.get("scaled") === "true" || query.get("state") === "sidebar-top-bar-scaled"} />;
}

export function SidebarTopBarScaledFixture() {
  return <SidebarTopBarFixtureBody scaled />;
}
