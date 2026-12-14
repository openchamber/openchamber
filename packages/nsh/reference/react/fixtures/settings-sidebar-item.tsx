import { useLayoutEffect, useRef, useState } from "react";

import { Icon } from "@/components/icon/Icon";
import { SettingsSidebarItem } from "@/components/sections/shared/SettingsSidebarItem";
import { formatMessage } from "@/lib/i18n";
import type { I18nKey, I18nParams } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import {
  settingsSidebarItemOpenState,
  settingsSidebarItemStates,
  sidebarMetadataPath,
  sidebarTitleKey,
} from "../../../src/ui/settings-sidebar-item.states";
import type { SettingsSidebarItemState } from "../../../src/ui/settings-sidebar-item.states";

const t = (key: I18nKey, params?: I18nParams) => formatMessage(dict, key, params);
type Menu = "context" | "dropdown";

function Row({ state, requestMenu }: { state: SettingsSidebarItemState; requestMenu: (id: string, menu: Menu) => void }) {
  const [selected, setSelected] = useState(state.selected ?? false);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = frame.current?.firstElementChild;
    if (!row) return;
    row.setAttribute("data-testid", state.id);
    const select = row.querySelector("button:not([data-slot='dropdown-menu-trigger'])");
    select?.setAttribute("data-testid", `${state.id}-select`);
    const title = select?.querySelector(".typography-ui-label");
    if (state.title !== "") title?.setAttribute("data-testid", `${state.id}-title`);
    select?.querySelector(".typography-micro")?.setAttribute("data-testid", `${state.id}-metadata`);
    const more = row.querySelector<HTMLButtonElement>("[data-slot='dropdown-menu-trigger']");
    if (state.touch) more?.setAttribute("data-testid", `${state.id}-more`);
    if (state.open) more?.click();
  }, [state]);
  return (
    <div
      ref={frame}
      data-testid={`${state.id}-frame`}
      data-settings-sidebar-pointer={state.touch ? "coarse" : "fine"}
      dir={state.direction ?? "ltr"}
      style={{ width: state.width }}
      onContextMenuCapture={() => requestMenu(state.id, "context")}
      onClickCapture={(event) => {
        if (event.target instanceof Element && event.target.closest("[data-slot='dropdown-menu-trigger']")) {
          requestMenu(state.id, "dropdown");
        }
      }}
      onKeyDownCapture={(event) => {
        if (event.target instanceof Element && event.target.closest("[data-slot='dropdown-menu-trigger']")
          && ["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
          requestMenu(state.id, "dropdown");
        }
      }}
    >
      <SettingsSidebarItem
        title={state.title ?? t(state.titleKey ?? sidebarTitleKey)}
        metadata={state.metadata ? t("settings.projects.team.description.ok", { path: sidebarMetadataPath }) : undefined}
        icon={state.icon ? <Icon name="folder" className="size-4" /> : undefined}
        selected={selected}
        onSelect={() => setSelected(true)}
        actions={state.actions?.map((action) => ({
          label: t(action.labelKey),
          icon: action.icon,
          destructive: action.destructive,
          onClick: () => undefined,
        }))}
      />
    </div>
  );
}

function Fixture({ rows }: { rows: readonly SettingsSidebarItemState[] }) {
  const requestedMenu = useRef<string | undefined>(rows[0]?.open ? `${rows[0].id}-dropdown` : undefined);
  useLayoutEffect(() => {
    const tagMenus = () => {
      const id = requestedMenu.current;
      if (!id) return;
      const menus = document.querySelectorAll("[data-slot='dropdown-menu-content']:not([data-testid])");
      for (const menu of menus) {
        menu.setAttribute("data-testid", id);
        menu.querySelectorAll("[role='menuitem']").forEach((item, index) => {
          item.setAttribute("data-testid", `${id}-action-${index}`);
        });
      }
    };
    const observer = new MutationObserver(tagMenus);
    observer.observe(document.body, { childList: true, subtree: true });
    tagMenus();
    return () => observer.disconnect();
  }, []);
  return (
    <div data-slot="dialog-content" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: 768, height: 380, gap: 12, padding: 16 }}>
      <style>{`
        [data-settings-sidebar-pointer="fine"] [data-slot='dropdown-menu-trigger'] { display: none; }
        [data-settings-sidebar-pointer="coarse"] [data-slot='dropdown-menu-trigger'] { display: inline-flex; }
      `}</style>
      {rows.map((state) => (
        <Row key={state.id} state={state} requestMenu={(id, menu) => { requestedMenu.current = `${id}-${menu}`; }} />
      ))}
    </div>
  );
}

export function SettingsSidebarItemFixture() {
  return <Fixture rows={settingsSidebarItemStates} />;
}

export function SettingsSidebarItemOpenFixture() {
  return <Fixture rows={[settingsSidebarItemOpenState]} />;
}
