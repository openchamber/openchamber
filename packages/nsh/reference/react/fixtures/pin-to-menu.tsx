import { DirectionProvider } from "@base-ui/react/direction-provider";
import { type ComponentProps, useLayoutEffect, useRef, useState } from "react";

import { PinToMenu } from "@/components/session/sidebar/sections/PinToMenu";
import { useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import {
  DEFAULT_SIDEBAR_SECTIONS,
  EMPTY_SIDEBAR_SECTION_FILTER,
  SIDEBAR_SECTIONS_MAX,
  type SidebarSectionEntry,
} from "@/lib/sidebarSections";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { pinListsForFixture, pinToMenuKeys, visiblePinToMenuStates, type PinToMenuState } from "../../../src/ui/pin-to-menu.states";
import { PortalsInFixture } from "./portals";

function Frame({ state }: { state: PinToMenuState }) {
  const { id, width, x, y, direction } = state;
  const { t } = useI18n();
  const anchor = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => setReady(true), []);
  const [slots] = useState(() => ({
    Sub: (props: ComponentProps<typeof DropdownMenuSub>) => <DropdownMenuSub defaultOpen={state.open} {...props} />,
    SubTrigger: (props: ComponentProps<typeof DropdownMenuSubTrigger>) => (
      <DropdownMenuSubTrigger {...props} data-testid={id} disabled={state.disabled} />
    ),
    SubContent: (props: ComponentProps<typeof DropdownMenuSubContent>) => <DropdownMenuSubContent {...props} dir={direction} />,
    Item: (props: ComponentProps<typeof DropdownMenuItem>) => (
      <DropdownMenuItem {...props} ref={(item) => {
        if (!item) return;
        const pinList = useSessionDisplayStore.getState().pinLists.find(({ name }) => name === item.textContent);
        const icon = item.querySelector("svg use")?.getAttribute("href");
        const part = icon === "#oc-add" ? "new" : icon === "#oc-unpin" ? "unpin" : pinList ? `list-${pinList.id}` : "default";
        item.setAttribute("data-testid", `${id}-${part}`);
        item.querySelector('svg use[href="#oc-check"]')?.parentElement?.setAttribute("data-testid", `${id}-check`);
      }} />
    ),
    Separator: () => <DropdownMenuSeparator data-testid={`${id}-separator`} />,
  }));
  const iconSpacing = state.iconSpacing ? "[&>svg]:me-1" : undefined;

  return (
    <DirectionProvider direction={direction}>
      <div dir={direction} data-testid={`${id}-frame`} style={{ position: "absolute", inlineSize: width, left: x, top: y, height: 28 }}>
        <DropdownMenu defaultOpen={state.parentOpen} modal={false}>
          <DropdownMenuTrigger ref={anchor} data-testid={`${id}-parent`} className="flex h-7 w-full items-center justify-center rounded-md typography-ui-label">
            {t(pinToMenuKeys.parent)}
          </DropdownMenuTrigger>
          {ready && (
            <DropdownMenuContent anchor={anchor.current} align="start" dir={direction} className="min-w-[180px]">
              <PinToMenu
                slots={slots}
                current={state.current}
                triggerClassName={iconSpacing}
                itemClassName={iconSpacing}
                onPin={() => undefined}
                onUnpin={() => undefined}
              />
            </DropdownMenuContent>
          )}
        </DropdownMenu>
      </div>
    </DirectionProvider>
  );
}

export function PinToMenuFixture() {
  const params = new URLSearchParams(location.search);
  const unit = params.get("unit") ?? "pin-to-menu";
  const states = visiblePinToMenuStates(unit).filter((state) => !params.get("state") || state.id === params.get("state"));
  const group = states[0]?.group;
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = useSessionDisplayStore.getState();
    const previousLocale = useI18nStore.getState();
    const sections = group === "section-limit" ? [
      ...DEFAULT_SIDEBAR_SECTIONS,
      ...Array.from({ length: SIDEBAR_SECTIONS_MAX }, (_, index): SidebarSectionEntry => ({
        kind: "custom",
        id: `section${index}`,
        name: `Section ${index + 1}`,
        grouping: "time",
        filter: EMPTY_SIDEBAR_SECTION_FILTER,
        claims: false,
        hideWhenEmpty: true,
      })),
    ] : [...DEFAULT_SIDEBAR_SECTIONS];
    useSessionDisplayStore.setState({ pinLists: pinListsForFixture(group), sections });
    if (group === "arabic") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    setReady(true);
    return () => {
      useSidebarSectionsUiStore.setState({ pinListRequest: null });
      useSessionDisplayStore.setState({ pinLists: previous.pinLists, sections: previous.sections });
      if (group === "arabic") useI18nStore.setState({ locale: previousLocale.locale, dictionary: previousLocale.dictionary });
    };
  }, [group]);
  return (
    <I18nProvider>
      <div className="relative bg-background text-foreground" style={{ width: 1080, height: 768 }}>
        <PortalsInFixture />
        {ready ? states.map((state) => <Frame key={state.id} state={state} />) : null}
      </div>
    </I18nProvider>
  );
}
