import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { SettingsSidebarLayout } from "@/components/sections/shared/SettingsSidebarLayout";
import { I18nProvider, useI18n } from "@/lib/i18n";
import type { VSCodeBootstrapConfig } from "@/lib/vscodeBootstrap";

import { lastRow, middleRow, settingsSidebarLayoutStates } from "../../../src/ui/settings-sidebar-layout.states";
import { Tag, Tagger } from "./tag";

function VSCodeFrame({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const bootstrap = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const key = "__VSCODE_CONFIG__";
    const previous = Object.getOwnPropertyDescriptor(window, key);
    const config: VSCodeBootstrapConfig = { panelType: "settings" };
    Object.defineProperty(window, key, { configurable: true, value: config });
    const restore = () => {
      if (previous) Object.defineProperty(window, key, previous);
      else Reflect.deleteProperty(window, key);
    };
    bootstrap.current = restore;
    setReady(true);
    return restore;
  }, []);
  useLayoutEffect(() => {
    if (ready) bootstrap.current?.();
  }, [ready]);
  return ready ? children : null;
}

function SidebarFrame({ state }: { state: (typeof settingsSidebarLayoutStates)[number] }) {
  const { id, width, height, direction, props, rowCount, label, initialRow, slots } = state;
  const { t } = useI18n();
  const rows = useRef<Array<HTMLDivElement | null>>([]);
  const jump = (row: number) => rows.current[row]?.scrollIntoView({ block: "start", behavior: "instant" });
  useLayoutEffect(() => {
    if (initialRow !== undefined) rows.current[initialRow]?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [initialRow]);
  const control = (slot: string, label: string, row: number, disabled = false) => (
    <button
      type="button"
      data-testid={`${id}-${slot}`}
      aria-label={label}
      disabled={disabled}
      className="flex h-8 shrink-0 items-center justify-center bg-muted/30 text-[13.5px] leading-[20px] hover:bg-interactive-hover focus-visible:bg-interactive-hover disabled:opacity-50"
      onClick={() => jump(row)}
    >
      {label}
    </button>
  );
  const sidebar = (
    <Tag id={id}>
      <SettingsSidebarLayout
        variant={props.variant}
        className={props.className}
        header={slots === "controls" ? control("next", t("chat.questionCard.next"), middleRow) : undefined}
        footer={slots ? control("end", t("chat.scrollToBottom.aria"), lastRow, slots === "disabled") : undefined}
      >
        {Array.from({ length: rowCount }, (_, row) => (
          <div
            key={row}
            ref={(node) => { rows.current[row] = node; }}
            data-testid={`${id}-row-${row}`}
            className="flex min-h-[26px] items-center rounded-md bg-muted/30 px-2 text-start text-[13.5px] leading-[20px]"
          >
            {!slots && (label ?? (row === 0 ? t("settings.page.projects.title") : t("settings.page.appearance.title")))}
          </div>
        ))}
      </SettingsSidebarLayout>
    </Tag>
  );
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
      {props.isVSCode ? <VSCodeFrame>{sidebar}</VSCodeFrame> : sidebar}
    </div>
  );
}

export function SettingsSidebarLayoutFixture() {
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
        {[settingsSidebarLayoutStates.slice(0, 5), settingsSidebarLayoutStates.slice(5)].map((states) => (
          <div key={states[0].id} className="flex gap-3">
            {states.map((state) => <SidebarFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
      <Tagger apply={(root) => {
        for (const { id } of settingsSidebarLayoutStates) {
          const layout = root.querySelector(`[data-testid="${id}"]`);
          layout?.querySelector(".overlay-scrollbar-container")?.setAttribute("data-testid", `${id}-scroll`);
          layout?.querySelector(".pointer-events-none.absolute.top-0")?.setAttribute("data-testid", `${id}-top-shadow`);
          layout?.querySelector(".pointer-events-none.absolute.bottom-0")?.setAttribute("data-testid", `${id}-bottom-shadow`);
        }
      }} />
    </I18nProvider>
  );
}
