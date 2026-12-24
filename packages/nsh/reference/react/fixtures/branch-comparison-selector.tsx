import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

import { BranchComparisonSelector } from "@/components/views/git/BranchComparisonSelector";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { branchComparisonSelectorStates } from "../../../src/ui/branch-comparison-selector.states";

type Frame = (typeof branchComparisonSelectorStates)[number][number];

function ignoreReaderWindowSize() {
  const swallow = (event: Event) => event.stopImmediatePropagation();
  const matchMedia = window.matchMedia;
  window.addEventListener("resize", swallow, true);
  window.matchMedia = (query) => {
    const list = matchMedia.call(window, query);
    if (query.includes("orientation")) list.addEventListener("change", swallow);
    return list;
  };
  return () => {
    window.removeEventListener("resize", swallow, true);
    window.matchMedia = matchMedia;
  };
}

function SelectorFrame({ state, openPreviews }: { state: Frame; openPreviews: boolean }) {
  const { id, width, direction = "ltr", offerAutomatic, props } = state;
  const { defaultOpen, tabletLayout, ...selectorProps } = props;
  const sheet = props.mobile && tabletLayout?.enabled === false;
  const frame = useRef<HTMLDivElement>(null);
  const frameStyle: CSSProperties & Record<"--oc-ui-start", string> = { width, "--oc-ui-start": direction === "rtl" ? "right" : "left" };

  useLayoutEffect(() => {
    const root = frame.current;
    const trigger = root?.querySelector("button");
    if (!root || !trigger) return;
    trigger.dataset.testid = id;
    if (!defaultOpen || !openPreviews) return;

    const popupRoot = sheet ? document.getElementById("mobile-overlay-root") : root;
    if (!popupRoot) return;
    const tag = () => {
      const command = popupRoot.querySelector<HTMLElement>('[data-slot="command"]');
      if (!command) return;
      command.dataset.testid = `${id}-picker-root`;
      command.querySelector('[data-slot="command-empty"]')?.setAttribute("data-testid", `${id}-picker-empty`);
      for (const row of command.querySelectorAll<HTMLElement>("[cmdk-item]")) {
        const rowID = `${id}-picker-${row.dataset.value}`;
        row.dataset.testid = rowID;
        row.querySelector("svg")?.setAttribute("data-testid", `${rowID}-check`);
      }
      if (sheet) popupRoot.querySelector("button")?.setAttribute("data-testid", "panel-close");
    };
    const observer = new MutationObserver(tag);
    observer.observe(popupRoot, { childList: true, subtree: true });
    trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    trigger.click();
    tag();
    return () => observer.disconnect();
  }, [defaultOpen, id, openPreviews, sheet]);

  return (
    <DirectionProvider direction={direction}>
      <div ref={frame} data-testid={`${id}-frame`} data-slot="dialog-content" dir={direction} style={frameStyle}>
        <BranchComparisonSelector
          {...selectorProps}
          onSelect={() => undefined}
          onSelectAutomatic={offerAutomatic ? () => undefined : undefined}
        />
      </div>
    </DirectionProvider>
  );
}

function SelectorRow({ row, openPreviews }: { row: readonly Frame[]; openPreviews: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, minHeight: row.length === 3 ? 226 : undefined }}>
      {row.map((state) => <SelectorFrame key={state.id} state={state} openPreviews={openPreviews} />)}
    </div>
  );
}

function PhoneRow({ ready, openPreviews }: { ready: () => void; openPreviews: boolean }) {
  useEffect(ready, [ready]);
  return <SelectorRow row={branchComparisonSelectorStates[2]} openPreviews={openPreviews} />;
}

export function BranchComparisonSelectorFixture() {
  const [restoreWidth, setRestoreWidth] = useState<(() => void) | null>(null);
  const [openPreviews, setOpenPreviews] = useState(false);
  const fixture = useRef<HTMLDivElement>(null);
  const phoneReady = useCallback(() => {
    restoreWidth?.();
    setOpenPreviews(true);
  }, [restoreWidth]);

  useLayoutEffect(() => {
    const root = fixture.current;
    const keepMenusOpen = (event: FocusEvent) => event.stopPropagation();
    root?.addEventListener("focusout", keepMenusOpen, true);
    const stopIgnoringWindowSize = ignoreReaderWindowSize();
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
    const direction = document.body.dir;
    document.body.dir = "ltr";
    return () => {
      root?.removeEventListener("focusout", keepMenusOpen, true);
      stopIgnoringWindowSize();
      document.body.dir = direction;
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  useEffect(() => {
    const descriptor = Object.getOwnPropertyDescriptor(window, "innerWidth");
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const restore = () => {
      if (descriptor) Object.defineProperty(window, "innerWidth", descriptor);
      else Reflect.deleteProperty(window, "innerWidth");
    };
    setRestoreWidth(() => restore);
    return restore;
  }, []);

  return (
    <I18nProvider>
      <div ref={fixture} dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, width: 1280, height: 800, boxSizing: "border-box" }}>
        <div id="mobile-overlay-root" />
        {branchComparisonSelectorStates.slice(0, 2).map((row) => <SelectorRow key={row[0].id} row={row} openPreviews={openPreviews} />)}
        {restoreWidth ? <PhoneRow ready={phoneReady} openPreviews={openPreviews} /> : null}
      </div>
    </I18nProvider>
  );
}
