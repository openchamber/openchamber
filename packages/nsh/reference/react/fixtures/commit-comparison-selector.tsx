import { useLayoutEffect, useRef, useState } from "react";

import { CommitComparisonSelector } from "@/components/views/git/CommitComparisonSelector";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { commitComparisonSelectorStates, comparisonCaptures, comparisonOverview } from "../../../src/ui/commit-comparison-selector.states";
import type { CommitComparisonFrame, ComparisonCapture } from "../../../src/ui/commit-comparison-selector.states";

function SelectorFrame({ frame }: { frame: CommitComparisonFrame }) {
  const { id, width, direction, props } = frame;
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trigger = root.current?.querySelector("button");
    trigger?.setAttribute("data-testid", id);
    if (!props.defaultOpen) return;

    const tag = () => {
      const sheet = document.querySelector('[role="dialog"]');
      const menu = document.querySelector('[data-slot="dropdown-menu-content"]');
      const picker = (sheet ?? menu)?.querySelector('[data-slot="command"]');
      if (!picker) return;
      if (sheet) {
        sheet.setAttribute("data-testid", "panel-overlay");
        const panel = sheet.firstElementChild;
        panel?.setAttribute("data-testid", "panel-sheet");
        const header = panel?.firstElementChild;
        header?.setAttribute("data-testid", "panel-header");
        header?.querySelector("h2")?.setAttribute("data-testid", "panel-title");
        header?.querySelector("button")?.setAttribute("data-testid", "panel-close");
      }
      picker.setAttribute("data-testid", `${id}-picker`);
      picker.querySelector('[cmdk-empty]')?.setAttribute("data-testid", `${id}-commits-empty`);
      for (const row of picker.querySelectorAll("[cmdk-item][data-value]")) {
        row.setAttribute("data-testid", `${id}-commits-${row.getAttribute("data-value")}`);
      }
      const retry = picker.querySelector("button");
      if (retry) {
        retry.setAttribute("data-testid", `${id}-retry`);
        retry.parentElement?.setAttribute("data-testid", `${id}-error`);
      }
      if (props.loading) {
        picker.querySelector('[data-slot="command-input-wrapper"]')?.nextElementSibling?.setAttribute("data-testid", `${id}-loading`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    trigger?.click();
    tag();
    return () => observer.disconnect();
  }, [id, props.defaultOpen, props.loading]);

  return (
    <div ref={root} dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex", alignItems: "center" }}>
      <CommitComparisonSelector
        commits={props.commits}
        selectedHash={props.selectedHash}
        loading={props.loading}
        error={props.error}
        mobile={"mobile" in props ? props.mobile : undefined}
        onSelect={() => undefined}
        onRefresh={() => undefined}
      />
    </div>
  );
}

function Fixture({ capture }: { capture?: ComparisonCapture }) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useUIStore.setState({ timeFormatPreference: "24h" });
    if (capture === "rtl") {
      void useI18nStore.getState().setLocale("ar").then(setReady);
      return;
    }
    if (capture === "phone") {
      const descriptor = Object.getOwnPropertyDescriptor(window, "innerWidth");
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
      setReady(true);
      return () => {
        if (descriptor) Object.defineProperty(window, "innerWidth", descriptor);
        else Reflect.deleteProperty(window, "innerWidth");
      };
    }
    setReady(true);
  }, [capture]);

  return (
    <I18nProvider>
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, minHeight: capture === "phone" ? "100dvh" : undefined }}>
        <div id="mobile-overlay-root" style={{ display: "contents" }} />
        {ready && (capture ? [commitComparisonSelectorStates[capture]] : comparisonOverview).map((frame) => (
          <SelectorFrame key={frame.id} frame={frame} />
        ))}
      </div>
    </I18nProvider>
  );
}

export function CommitComparisonSelectorFixture() {
  return <Fixture />;
}

export const commitComparisonSelectorFixtures = comparisonCaptures.map((capture) => [
  `commit-comparison-selector-${capture}`, () => <Fixture capture={capture} />,
] as const);
