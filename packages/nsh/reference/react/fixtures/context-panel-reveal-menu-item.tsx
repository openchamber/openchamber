import { useLayoutEffect, useState } from "react";

import { ContextPanelRevealMenuItem } from "@/components/layout/ContextPanelRevealMenuItem";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MenuDisabledReason } from "@/components/ui/menu-disabled-reason";
import { Toaster } from "@/components/ui/sonner";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as german } from "@/lib/i18n/messages/de";

import { createWebAPIs } from "../../../../web/src/api/index";
import { contextPanelRevealMenuItemStates, revealMenuFixture, revealPlatforms } from "../../../src/ui/context-panel-reveal-menu-item.states";
import type { ContextPanelRevealMenuItemState } from "../../../src/ui/context-panel-reveal-menu-item.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function RevealRow({ state }: { state: ContextPanelRevealMenuItemState }) {
  const { t } = useI18n();
  const { id, width, direction, availability, props } = state;
  const [api] = useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      runtime: { ...web.runtime, platform: availability === "browser" ? "web" as const : "desktop" as const },
      files: {
        ...web.files,
        revealPath: availability === "missing" ? undefined : async () => {
          if (availability === "rejects") throw new Error("reveal rejected");
          return { success: availability !== "unsuccessful" };
        },
      },
    };
  });
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <RuntimeAPIContext.Provider value={api}>
        <MenuDisabledReason.Provider value={availability === "disabled" ? t("common.unavailable") : null}>
          <Tag id={id}>
            <ContextPanelRevealMenuItem {...props} />
          </Tag>
        </MenuDisabledReason.Provider>
      </RuntimeAPIContext.Provider>
    </div>
  );
}

function tagError(root: HTMLElement) {
  root.querySelector('[data-sonner-toast][data-type="error"]')?.setAttribute("data-testid", revealMenuFixture.error);
}

function MenuFixture() {
  const { t } = useI18n();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [platform, setPlatform] = useState<typeof revealPlatforms[number]>(revealPlatforms[0]);
  return (
    <div style={{ position: "relative", width: revealMenuFixture.width, height: revealMenuFixture.height, padding: 16 }}>
      <PortalsInFixture />
      <Tagger apply={tagError} />
      <DropdownMenu defaultOpen modal={false}>
        <DropdownMenuTrigger
          ref={setAnchor}
          data-testid={revealMenuFixture.trigger}
          className="flex h-7 w-40 items-center typography-ui-label"
        >
          {t("diffView.actions.moreActions")}
        </DropdownMenuTrigger>
        {anchor ? (
          <DropdownMenuContent anchor={anchor} align="start">
            {contextPanelRevealMenuItemStates.map((state) => <RevealRow key={`${platform.id}-${state.id}`} state={state} />)}
          </DropdownMenuContent>
        ) : null}
      </DropdownMenu>
      <div style={{ position: "absolute", insetInlineEnd: 16, top: 16, display: "flex", gap: 4 }}>
        {revealPlatforms.slice(1).map((choice) => <Button key={choice.id} data-testid={`reveal-platform-${choice.id}`} variant="outline" size="sm" onClick={() => {
          Object.defineProperty(navigator, "userAgent", { configurable: true, value: choice.agent });
          setPlatform(choice);
        }}>{choice.id}</Button>)}
      </div>
      <Toaster position="top-left" />
    </div>
  );
}

export function ContextPanelRevealMenuItemFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const agent = Object.getOwnPropertyDescriptor(navigator, "userAgent");
    const { locale, dictionary } = useI18nStore.getState();
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: revealPlatforms[0].agent });
    useI18nStore.setState({ locale: revealMenuFixture.locale, dictionary: german });
    setReady(true);
    return () => {
      if (agent) Object.defineProperty(navigator, "userAgent", agent);
      else Reflect.deleteProperty(navigator, "userAgent");
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);
  return (
    <I18nProvider>
      {ready ? <MenuFixture /> : null}
    </I18nProvider>
  );
}
