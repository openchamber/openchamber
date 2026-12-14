import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { JevAccessNote, SettingsInlineLink } from "@/components/sections/classification/JevAccessNote";
import { openClassificationProviders } from "@/components/sections/classification/classifierSources";
import { SETTINGS_HELPER_CLASS } from "@/components/sections/shared/SettingsSection";
import { formatMessage, LOCALES, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { I18nContext } from "@/lib/i18n/react-context";
import type { I18nContextValue } from "@/lib/i18n/react-context";
import { LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";

import { jevAccessNoteLocale, jevAccessNoteStates, settingsInlineLinkState } from "../../../src/ui/jev-access-note.states";
import { Tag, Tagger } from "./tag";

const i18n: I18nContextValue = {
  locale: jevAccessNoteLocale,
  direction: "ltr",
  locales: LOCALES,
  setLocale: useI18nStore.getState().setLocale,
  label: (locale) => formatMessage(dict, LOCALE_LABEL_KEYS[locale]),
  t: (key, params) => formatMessage(dict, key, params),
};

function renderNote({ props, sourceNameKey }: (typeof jevAccessNoteStates)[number]) {
  const routing = useRoutingStore.getInitialState();
  const policy = useEnterprisePolicyStore.getInitialState();
  const previousRouting = { ...routing };
  const previousEnterpriseMode = policy.enterpriseMode;
  try {
    Object.assign(routing, {
      available: props.available ?? false,
      jevAvailable: props.jevAvailable ?? false,
      enterpriseMode: false,
      classifier: sourceNameKey ? { selected: "custom", effective: "custom", sources: [] } : null,
    } satisfies Partial<typeof routing>);
    policy.enterpriseMode = props.enterpriseMode ?? false;
    return renderToStaticMarkup(
      <I18nContext.Provider value={i18n}>
        <JevAccessNote />
      </I18nContext.Provider>,
    );
  } finally {
    Object.assign(routing, previousRouting);
    policy.enterpriseMode = previousEnterpriseMode;
  }
}

function tag(root: HTMLElement) {
  for (const { id } of jevAccessNoteStates) {
    const note = root.querySelector(`[data-testid="${id}-frame"] p`);
    note?.setAttribute("data-testid", id);
    note?.querySelector("button")?.setAttribute("data-testid", `${id}-link`);
  }
}

export function JevAccessNoteFixture() {
  const [notes] = useState(() => jevAccessNoteStates.map(renderNote));
  const [activated, setActivated] = useState<string | null>(null);
  const inline = settingsInlineLinkState;

  const openProviders = (id: string) => {
    const store = useUIStore.getState();
    store.clearSettingsJumpRequest();
    store.setSettingsProvidersClassificationRequested(false);
    openClassificationProviders();
    const { settingsJumpRequest, settingsProvidersClassificationRequested } = useUIStore.getState();
    if (settingsJumpRequest?.page === "providers" && settingsJumpRequest.itemId === "providers.classification" && settingsProvidersClassificationRequested) {
      setActivated(id);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={tag} />
      <div
        data-testid={`${inline.id}-frame`}
        className={SETTINGS_HELPER_CLASS}
        style={{ width: inline.width, display: "flex", flexDirection: "column", alignItems: "flex-start" }}
      >
        <Tag id={inline.id}>
          <SettingsInlineLink onClick={() => setActivated(inline.id)}>{i18n.t(inline.link)}</SettingsInlineLink>
        </Tag>
        {activated === inline.id && <div data-testid={`${inline.id}-activated`} style={{ height: 1, width: "100%" }} />}
      </div>
      {jevAccessNoteStates.map(({ id, width, direction }, index) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <div
            style={{ display: "contents" }}
            dangerouslySetInnerHTML={{ __html: notes[index] }}
            onClick={(event) => {
              if (event.target instanceof HTMLElement && event.target.closest("button")) openProviders(id);
            }}
          />
          {activated === id && <div data-testid={`${id}-activated`} style={{ height: 1, width: "100%" }} />}
        </div>
      ))}
    </div>
  );
}
