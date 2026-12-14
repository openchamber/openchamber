import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useEffect, useLayoutEffect, useRef } from "react";

import { SourceBoardAcrossNote } from "@/components/sourceBoard/SourceBoardAcrossNote";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { acrossNoteLocale, acrossNoteProviderLabels, sourceBoardAcrossNoteStates } from "../../../src/ui/source-board-across-note.states";
import type { SourceBoardAcrossNoteState } from "../../../src/ui/source-board-across-note.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of sourceBoardAcrossNoteStates) {
    const trigger = root.querySelector(`[data-testid="${id}-frame"] [data-slot="dropdown-menu-trigger"]`);
    if (!trigger) continue;
    trigger.setAttribute("data-testid", id);
    const popupId = trigger.getAttribute("aria-controls");
    const popup = popupId ? root.querySelector(`#${CSS.escape(popupId)}[data-open]`) : null;
    if (!popup) continue;
    const label = popup.querySelector('[data-slot="dropdown-menu-label"]');
    label?.setAttribute("data-testid", `${id}-label`);
    const rows = popup.querySelectorAll(":scope > div.flex.flex-col");
    rows.forEach((row, index) => {
      const rowId = `${id}-row-${index}`;
      row.setAttribute("data-testid", rowId);
      row.children[0]?.setAttribute("data-testid", `${rowId}-name`);
      row.children[1]?.setAttribute("data-testid", `${rowId}-reason`);
    });
  }
}

function Frame({ state }: { state: SourceBoardAcrossNoteState }) {
  const frame = useRef<HTMLDivElement>(null);
  const { defaultOpen, leftOut, root, askedProvider } = state.props;
  useEffect(() => {
    if (!defaultOpen) return;
    const trigger = frame.current?.querySelector<HTMLButtonElement>("button");
    trigger?.focus();
    trigger?.click();
  }, [defaultOpen]);

  return (
    <div
      ref={frame}
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: state.width, minHeight: 28 }}
    >
      <DirectionProvider direction={state.direction}>
        <SourceBoardAcrossNote leftOut={leftOut} root={root} askedProvider={askedProvider} />
      </DirectionProvider>
    </div>
  );
}

export function SourceBoardAcrossNoteFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    const previous = useSourceControlProviderRegistry.getState();
    const language = useI18nStore.getState();
    const ordered = Array.from(acrossNoteProviderLabels, ([id, label]) => ({ ...unknownProviderDescriptor(id), label }));
    useSourceControlProviderRegistry.setState({ ordered, byId: new Map(ordered.map((provider) => [provider.id, provider])) });
    useI18nStore.setState({ locale: acrossNoteLocale, dictionary: arabic });
    return () => {
      useSourceControlProviderRegistry.setState({ ordered: previous.ordered, byId: previous.byId });
      useI18nStore.setState({ locale: language.locale, dictionary: language.dictionary });
    };
  }, []);

  return locale === acrossNoteLocale ? (
    <I18nProvider>
      <Tagger apply={tag} />
      <div
        data-slot="dialog-content"
        dir="ltr"
        className="bg-background text-foreground antialiased"
        style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 16px 360px" }}
      >
        {sourceBoardAcrossNoteStates.map((state) => <Frame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  ) : null;
}
