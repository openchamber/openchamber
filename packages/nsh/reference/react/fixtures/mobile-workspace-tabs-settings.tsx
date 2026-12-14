import { Popover } from "@base-ui/react/popover";
import { useLayoutEffect, useState } from "react";

import { MobileWorkspaceTabsSettings } from "@/components/sections/openchamber/MobileWorkspaceTabsSettings";
import { Button } from "@/components/ui/button";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";
import { useI18nStore } from "@/lib/i18n/store";
import { pluginIdFromMode } from "@/lib/surfaces/modes";
import { useUIStore } from "@/stores/useUIStore";

import {
  initialWorkspaceTabPreset,
  workspaceTabFrames,
  workspaceTabPresets,
  type WorkspaceTabPreset,
} from "../../../src/ui/mobile-workspace-tabs-settings.states";
import { Tag } from "./tag";

function seed(preset: WorkspaceTabPreset) {
  useGuestsStore.setState({
    guests: preset.extensions.map(({ mode, name }) => {
      const guest = {
        id: pluginIdFromMode(mode),
        name: name ?? "",
        icon: "",
        entry: "panel.html",
        entryMobile: true as const,
        capabilities: { requested: [], granted: [] },
      };
      if (name === undefined) Reflect.deleteProperty(guest, "name");
      return guest;
    }),
  });
  useI18nStore.setState({ locale: preset.locale, dictionary: preset.locale === "ar" ? arabic : english });
  useUIStore.setState({ mobileWorkspaceTabOrder: preset.order, mobileWorkspaceHiddenTabs: preset.hidden });
}

const anchor = "layout.mobile-workspace-tabs";

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagTrigger(trigger: Element | null | undefined, id: string, popups: Element[], text?: string) {
  tag(trigger, id);
  if (!trigger || (!trigger.hasAttribute("data-popup-open") && trigger.getAttribute("aria-expanded") !== "true")) return;
  const expectedText = text ?? trigger.getAttribute("aria-label");
  const popup = popups.find((element) => element.textContent === expectedText && !element.hasAttribute("data-testid"));
  tag(popup, `${id}-tooltip`);
}

function tagFrames(preset: WorkspaceTabPreset) {
  const popups = [...document.querySelectorAll('[data-slot="tooltip-content"]')];
  for (const popup of popups) popup.removeAttribute("data-testid");
  const openPopups = popups.filter((popup) => popup.hasAttribute("data-open"));
  const info = useI18nStore.getState().dictionary["settings.layout.general.mobileTabs.info"];

  for (const { id } of workspaceTabFrames(preset)) {
    const frame = document.querySelector(`[data-testid="${id}-frame"]`);
    const section = frame?.querySelector(`section[data-settings-item="${anchor}"]`);
    if (!section) continue;

    tag(section, id);
    tag(section.querySelector("h2"), `${id}-title`);
    tagTrigger(section.querySelector("button[aria-expanded]"), `${id}-info`, openPopups, info);

    const list = section.lastElementChild?.firstElementChild;
    tag(list, `${id}-list`);
    for (const toggle of list?.querySelectorAll(`[data-settings-item^="${anchor}."]`) ?? []) {
      const tab = toggle.getAttribute("data-settings-item")?.slice(anchor.length + 1);
      const rowId = `${id}-list-${tab}`;
      const checkbox = toggle.querySelector('[role="checkbox"]');
      tag(toggle.parentElement, `${rowId}-row`);
      tagTrigger(toggle.previousElementSibling, `${rowId}-reorder`, openPopups);
      tag(toggle, `${rowId}-toggle`);
      tag(checkbox, `${rowId}-checkbox`);
      tag(toggle.querySelector(":scope > div > div > span"), `${rowId}-label`);
    }
  }
}

export function MobileWorkspaceTabsSettingsFixture() {
  const [preset, setPreset] = useState(() => {
    window.__OPENCHAMBER_SURFACE__ = "mobile";
    seed(initialWorkspaceTabPreset);
    return initialWorkspaceTabPreset;
  });

  useLayoutEffect(() => {
    const observer = new MutationObserver(() => tagFrames(preset));
    tagFrames(preset);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ["aria-expanded", "data-open", "data-popup-open"],
    });
    return () => observer.disconnect();
  }, [preset]);

  return (
    <I18nProvider>
      <Popover.Root>
        <Popover.Portal keepMounted container={document.getElementById("fixture")}>
          <div dir="ltr" className="flex flex-col items-start gap-3 p-4">
            <div className="flex items-start gap-3">
              {workspaceTabFrames(preset).map(({ id, width, direction }) => (
                <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                  <MobileWorkspaceTabsSettings />
                </div>
              ))}
            </div>
            <div className="flex gap-3">
              {workspaceTabPresets.map((next, index) => (
                <Tag key={next.id} id={`${next.id}-show`}>
                  <Button variant="ghost" size="sm" onClick={() => {
                    seed(next);
                    setPreset(next);
                  }}>
                    {["Defaults", "All tabs hidden", "Arabic"][index]}
                  </Button>
                </Tag>
              ))}
            </div>
          </div>
        </Popover.Portal>
      </Popover.Root>
    </I18nProvider>
  );
}
