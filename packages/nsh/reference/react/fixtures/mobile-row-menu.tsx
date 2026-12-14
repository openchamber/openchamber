import { useEffect, useRef } from "react";

import { MobileRowMenu } from "@/apps/mobileSidebar/MobileRowMenu";
import { ContextMenuItem } from "@/components/ui/context-menu";
import { I18nProvider, formatMessage, useI18n } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import {
  mobileRowMenuItems,
  mobileRowMenuLabel,
  mobileRowMenuLongLabel,
  mobileRowMenuStates,
  type MobileRowMenuState,
} from "../../../src/ui/mobile-row-menu.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

function FixtureRow({ state }: { state: MobileRowMenuState }) {
  const { t } = useI18n();
  const trigger = useRef<HTMLButtonElement>(null);
  const { id } = state;
  const label = state.longLabel ? formatMessage(french, mobileRowMenuLongLabel) : t(mobileRowMenuLabel);

  useEffect(() => {
    if (!state.defaultOpen || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    trigger.current.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: rect.left,
      clientY: rect.bottom,
    }));
  }, [state.defaultOpen]);

  return (
    <div dir={state.direction} data-testid={`${id}-frame`} style={{ width: state.width }}>
      <Tag id={id}>
        <MobileRowMenu
          disabled={state.disabled}
          menu={state.empty ? null : mobileRowMenuItems.map((item) => (
            <ContextMenuItem
              key={item.id}
              data-testid={`${id}-${item.id}`}
              disabled={item.disabled}
              ref={state.defaultOpen && item.id === "rename" ? (element) => {
                if (!element) return;
                requestAnimationFrame(() => {
                  if (element.hasAttribute("data-highlighted")) return;
                  element.closest('[role="menu"]')?.dispatchEvent(new KeyboardEvent("keydown", {
                    key: "Home",
                    bubbles: true,
                    cancelable: true,
                  }));
                });
              } : undefined}
            >
              <span>{t(item.label)}</span>
            </ContextMenuItem>
          ))}
        >
          <button
            ref={trigger}
            type="button"
            data-testid={`${id}-row`}
            aria-label={label}
            className="flex h-11 w-full items-center rounded-lg px-2 text-start typography-ui-label hover:bg-interactive-hover focus-visible:bg-interactive-hover active:bg-muted/30"
          >
            <span className="min-w-0 truncate">{label}</span>
          </button>
        </MobileRowMenu>
      </Tag>
    </div>
  );
}

export function MobileRowMenuFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 16px 100px" }}>
        {mobileRowMenuStates.map((state) => <FixtureRow key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
