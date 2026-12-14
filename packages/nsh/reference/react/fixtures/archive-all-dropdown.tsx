import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Popover } from "@base-ui/react/popover";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ArchiveAllDropdown } from "@/components/session/ArchiveAllDropdown";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import { archiveAllDropdownLocale, archiveAllDropdownStates } from "../../../src/ui/archive-all-dropdown.states";

export function ArchiveAllDropdownFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: archiveAllDropdownLocale, dictionary: dict });
  }, []);

  return (
    <I18nProvider>
      <Popover.Root>
        <Popover.Portal keepMounted container={document.getElementById("fixture")} style={{ display: "contents" }}>
          <ArchiveAllCases />
        </Popover.Portal>
      </Popover.Root>
    </I18nProvider>
  );
}

function ArchiveAllCases() {
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const fixture = root.current;
    if (!fixture) return;
    const rows = [...fixture.querySelectorAll<HTMLElement>("[data-archive-case]")];
    const triggers = rows.map((row) => row.querySelector<HTMLButtonElement>("button"));
    const seededMenu = triggers[archiveAllDropdownStates.findIndex((state) => state.menuOpen)];
    const seededTooltip = triggers[archiveAllDropdownStates.findIndex((state) => state.tooltipOpen)];
    let tooltipOwner = seededTooltip;
    const tooltipOwners = new WeakMap<Element, string>();
    const ownerId = (trigger: Element | null | undefined) => trigger?.closest<HTMLElement>("[data-archive-case]")?.dataset.archiveCase;
    const trackTooltip = (event: Event) => {
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (button instanceof HTMLButtonElement && ownerId(button)) tooltipOwner = button;
    };
    const releaseSeed = () => seededTooltip?.dispatchEvent(new MouseEvent("mouseleave", { relatedTarget: document.body }));
    const tag = () => {
      let menuSeen = false;
      let tooltipSeen = false;
      for (const trigger of triggers) {
        const id = ownerId(trigger);
        const controls = trigger?.getAttribute("aria-controls");
        const menu = controls ? document.getElementById(controls) : null;
        const [confirm, cancel] = menu?.querySelectorAll('[role="menuitem"]') ?? [];
        if (id && confirm && cancel) {
          confirm.setAttribute("data-testid", `${id}-confirm`);
          cancel.setAttribute("data-testid", `${id}-cancel`);
          menuSeen ||= trigger === seededMenu;
        }
      }
      for (const tooltip of document.querySelectorAll('[data-slot="tooltip-content"]')) {
        const id = tooltipOwners.get(tooltip) ?? ownerId(tooltipOwner);
        if (!id) continue;
        tooltipOwners.set(tooltip, id);
        tooltip.setAttribute("data-testid", `${id}-tooltip`);
        tooltipSeen ||= id === ownerId(seededTooltip);
      }
      if (menuSeen && tooltipSeen) {
        for (const [index, row] of rows.entries()) {
          const id = row.dataset.archiveCase;
          row.setAttribute("data-testid", `${id}-frame`);
          triggers[index]?.setAttribute("data-testid", id ?? "");
          triggers[index]?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
        }
        setReady(true);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-controls"] });
    fixture.addEventListener("mouseover", trackTooltip, true);
    fixture.addEventListener("focusin", trackTooltip, true);
    document.addEventListener("pointerdown", releaseSeed, { once: true });
    document.addEventListener("keydown", releaseSeed, { once: true });
    const frame = requestAnimationFrame(() => {
      seededMenu?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, buttons: 1, detail: 1 }));
      seededTooltip?.dispatchEvent(new MouseEvent("mouseenter"));
      seededTooltip?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      fixture.removeEventListener("mouseover", trackTooltip, true);
      fixture.removeEventListener("focusin", trackTooltip, true);
      document.removeEventListener("pointerdown", releaseSeed);
      document.removeEventListener("keydown", releaseSeed);
    };
  }, []);

  return (
    <div ref={root} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", padding: "16px 112px" }}>
      {archiveAllDropdownStates.map(({ id, width, direction, hasAction }) => (
        <DirectionProvider key={id} direction={direction}>
          <div data-archive-case={id} dir={direction} style={{ display: "flex", justifyContent: "flex-end", alignItems: "flex-start", width, height: 96 }}>
            <ArchiveAllDropdown onArchiveAll={hasAction ? () => undefined : undefined} />
          </div>
        </DirectionProvider>
      ))}
      <div data-testid={ready ? "archive-all-dropdown-outside" : undefined} style={{ width: 96, height: 32 }} />
    </div>
  );
}
