import { Popover } from "@base-ui/react/popover";
import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useState } from "react";

import { SearchInMenu } from "@/components/search/SearchInMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { searchInMenuActionKeys, searchInMenuStates } from "../../../src/ui/search-in-menu.states";
import type { SearchInMenuState } from "../../../src/ui/search-in-menu.states";

function SearchInMenuFrame({ state }: { state: SearchInMenuState }) {
  const { id, width, direction, props, action } = state;
  const [scope, setScope] = useState(props.scope);
  const { t } = useI18n();
  return (
    <DirectionProvider direction={direction}>
      <div dir={direction} data-testid={`${id}-frame`} style={{ width, height: props.mobile ? 36 : 24, display: "flex", alignItems: "flex-start" }}>
        <SearchInMenu
          {...props}
          scope={scope}
          onChange={setScope}
          actions={action ? <DropdownMenuItem data-testid={`${id}-action`} disabled={action === "disabled"}>{t(searchInMenuActionKeys[action])}</DropdownMenuItem> : undefined}
        />
      </div>
    </DirectionProvider>
  );
}

function TagSearchMenus() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const tag = (node: Element | null, id: string) => node?.setAttribute("data-testid", id);
    const owned = (trigger: Element, attribute: string) => {
      const id = trigger.getAttribute(attribute);
      return id ? document.getElementById(id) : null;
    };
    const update = () => {
      for (const { id } of searchInMenuStates) {
        const trigger = fixture.querySelector(`[data-testid="${id}-frame"] [data-search-in-trigger]`);
        if (!trigger) continue;
        tag(trigger, id);
        const tooltip = owned(trigger, "aria-describedby");
        if (tooltip?.matches('[data-slot="tooltip-content"]')) {
          tag(tooltip, `${id}-tooltip`);
        }
        const menu = owned(trigger, "aria-controls");
        if (!menu?.hasAttribute("data-search-in-menu")) continue;
        tag(menu, `${id}-menu`);
        tag(menu.querySelector('[data-slot="dropdown-menu-radio-group"]'), `${id}-group`);
        tag(menu.querySelector('[data-slot="dropdown-menu-label"]'), `${id}-label`);
        tag(menu.querySelector('[data-slot="dropdown-menu-separator"]'), `${id}-separator`);
        for (const option of menu.querySelectorAll("[data-search-in-option]")) {
          tag(option, `${id}-${option.getAttribute("data-search-in-option")}`);
        }
      }
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(fixture, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-controls", "aria-describedby"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

function SearchInMenuMatrix() {
  const { locale, t, setLocale } = useI18n();
  const enabled = useUIStore((state) => state.messageSearchEnabled);
  const buttonStyle = { fontSize: 13.5, lineHeight: "20px" };
  return (
    <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 192px" }}>
      {searchInMenuStates.map((state) => <SearchInMenuFrame key={state.id} state={state} />)}
      <button type="button" data-testid="search-in-menu-availability" style={buttonStyle} aria-pressed={enabled}
        onClick={() => useUIStore.setState({ messageSearchEnabled: !enabled })}>
        {t("settings.openchamber.messageSearch.title")}
      </button>
      <button type="button" data-testid={locale === "ar" ? "search-in-menu-arabic-ready" : "search-in-menu-arabic"} style={buttonStyle}
        onClick={() => setLocale("ar")}>
        {t("common.language.arabic")}
      </button>
      <TagSearchMenus />
    </div>
  );
}

export function SearchInMenuFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = useUIStore.getState().messageSearchEnabled;
    useUIStore.setState({ messageSearchEnabled: true });
    setReady(true);
    return () => useUIStore.setState({ messageSearchEnabled: previous });
  }, []);
  return ready ? (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <SearchInMenuMatrix />
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  ) : null;
}
