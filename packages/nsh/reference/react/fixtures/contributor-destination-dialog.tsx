import { useEffect, useState } from "react";
import type { ComponentProps } from "react";

import { ContributorDestinationDialog } from "@/components/views/git/ContributorDestinationDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { contributorDestinationDialogStates } from "../../../src/ui/contributor-destination-dialog.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement, id: string) {
  const popup = root.querySelector('[data-slot="dialog-content"]');
  popup?.setAttribute("data-testid", id);
  root.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
  popup?.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", `${id}-title`);
  popup?.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", `${id}-description`);
  popup?.querySelector('[data-slot="dialog-footer"] button')?.setAttribute("data-testid", `${id}-cancel`);
  popup?.querySelectorAll(":scope > .flex-col > button").forEach((row, index) => {
    const rowId = `${id}-remote-${index}`;
    row.setAttribute("data-testid", rowId);
    row.querySelector(":scope > span > span:first-child")?.setAttribute("data-testid", `${rowId}-name`);
    row.querySelector(":scope > span > span:last-child")?.setAttribute("data-testid", `${rowId}-classification`);
  });
  const close = popup?.querySelector('[data-slot="dialog-close"]');
  const closeLabel = close?.querySelector<HTMLElement>(".sr-only");
  if (close && closeLabel?.textContent) {
    close.setAttribute("aria-label", closeLabel.textContent);
    closeLabel.hidden = true;
  }
}

const fixture = ({ id, locale, props }: (typeof contributorDestinationDialogStates)[number]) =>
  function ContributorDestinationDialogFixture() {
    const [frame, setFrame] = useState<HTMLDivElement | null>(null);
    const [candidates, setCandidates] = useState<ComponentProps<typeof ContributorDestinationDialog>["candidates"]>(props.candidates);
    const ready = useI18nStore((state) => state.locale === locale);
    useEffect(() => {
      if (!ready) void useI18nStore.getState().setLocale(locale);
    }, [locale, ready]);

    return (
      <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", width: "100vw", height: "100vh" }}>
        <Tagger apply={(root) => tag(root, id)} />
        {frame && ready ? (
          <I18nProvider>
            <OverlayContainerContext.Provider value={frame}>
              <ContributorDestinationDialog candidates={candidates} onSelect={() => setCandidates(null)} />
            </OverlayContainerContext.Provider>
          </I18nProvider>
        ) : null}
      </div>
    );
  };

export const contributorDestinationDialogFixtures = contributorDestinationDialogStates.map((state) => [state.id, fixture(state)] as const);
