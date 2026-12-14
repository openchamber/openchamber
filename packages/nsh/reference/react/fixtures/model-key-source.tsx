import { useLayoutEffect, useState } from "react";

import { ModelKeySource } from "@/components/session/spaces/ModelKeySource";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";

import {
  modelKeySourceColumns,
  modelKeySourceFixtureControls,
  modelKeySourceStates,
  showModelKeySourceState,
} from "../../../src/ui/model-key-source.states";
import type { ModelKeySourceState } from "../../../src/ui/model-key-source.states";

function tagRenderedParts() {
  for (const { id, props: { provider, login } } of modelKeySourceStates) {
    const root = document.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!root) continue;
    root.setAttribute("data-testid", id);
    const tag = (element: Element | null | undefined, name: string) => element?.setAttribute("data-testid", `${id}-${name}`);
    const paragraphs = [...root.querySelectorAll("p")];
    if (provider.custom) {
      tag(paragraphs[0], "custom-note");
      tag(paragraphs[1], "loopback");
      continue;
    }
    if (!provider.key) {
      tag(paragraphs[0], "login-only");
      tag(paragraphs[1], "login-no-end");
      continue;
    }
    const trigger = root.querySelector('[data-slot="select-trigger"]');
    tag(trigger, "select");
    tag(root.querySelector('input[data-slot="input"]:not([type="password"])'), "env");
    tag(root.querySelector('input[data-slot="input"][type="password"]'), "key");
    if (provider.storedLogin) tag(paragraphs.shift(), "stored-login");
    for (const paragraph of paragraphs) {
      tag(paragraph, paragraph.classList.contains("text-status-warning") ? "login-no-end" : "source-note");
    }
    const popupId = trigger?.getAttribute("aria-controls");
    const popup = popupId ? document.getElementById(popupId) : null;
    const sources = [...(login ? ["login"] : []), ...(provider.storedKey ? ["stored"] : []), "env", "typed"];
    popup?.querySelectorAll('[data-slot="select-item"]').forEach((option, index) => {
      const source = sources[index];
      if (source) tag(option, `select-item-${source}`);
    });
  }
}

function Frame({ state: { id, width, direction, props } }: { state: ModelKeySourceState }) {
  const [choice, setChoice] = useState(props.choice);
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <ModelKeySource {...props} choice={choice} onChange={(change) => setChoice((previous) => ({ ...previous, ...change }))} />
    </div>
  );
}

function States() {
  const keysLocked = useEnterprisePolicyStore((state) => state.enterpriseMode);
  const { locale, setLocale } = useI18n();
  const { policy, locale: language } = modelKeySourceFixtureControls;
  useLayoutEffect(() => {
    const { enterpriseMode } = useEnterprisePolicyStore.getState();
    useEnterprisePolicyStore.setState({ enterpriseMode: new URLSearchParams(location.search).get("keysLocked") === "true" });
    const observer = new MutationObserver(tagRenderedParts);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-controls"] });
    tagRenderedParts();
    return () => {
      observer.disconnect();
      useEnterprisePolicyStore.setState({ enterpriseMode });
    };
  }, []);

  return (
    <div dir="ltr" style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        {modelKeySourceColumns.map((column) => (
          <div key={column[0].id} style={{ width: 340, display: "flex", flexDirection: "column", gap: 12 }}>
            {column.filter((state) => showModelKeySourceState(state, keysLocked, locale === "ar")).map((state) => (
              <Frame key={state.id} state={state} />
            ))}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <Button data-testid={policy.id} variant="outline" size="sm" aria-pressed={keysLocked} onClick={() => useEnterprisePolicyStore.setState({ enterpriseMode: !keysLocked })}>
          {policy.label}
        </Button>
        <Button data-testid={language.id} variant="outline" size="sm" aria-pressed={locale === "ar"} onClick={() => void setLocale(locale === "ar" ? "en" : "ar")}>
          {language.label}
        </Button>
      </div>
    </div>
  );
}

export function ModelKeySourceFixture() {
  return <I18nProvider><States /></I18nProvider>;
}
