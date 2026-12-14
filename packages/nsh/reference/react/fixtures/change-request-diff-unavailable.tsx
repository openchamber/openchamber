import { useLayoutEffect, useState } from "react";

import { ChangeRequestDiffUnavailable } from "@/components/views/git/ChangeRequestDiffUnavailable";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { acmeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import {
  changeRequestDiffUnavailableFixtureWidth,
  changeRequestDiffUnavailableLocale,
  changeRequestDiffUnavailableStates,
} from "../../../src/ui/change-request-diff-unavailable.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of changeRequestDiffUnavailableStates) {
    const note = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    note?.setAttribute("data-testid", id);
    note?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
    note?.querySelector("p")?.setAttribute("data-testid", `${id}-text`);
  }
}

export function ChangeRequestDiffUnavailableFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const base = acmeDescriptor();
    const byId = new Map(changeRequestDiffUnavailableStates.flatMap(({ props: { provider, descriptor } }) => {
      if (!provider || !descriptor) return [];
      return [[provider, acmeDescriptor({
        id: provider,
        label: descriptor.label,
        terminology: { ...base.terminology, ...descriptor.terminology },
        features: { ...base.features, changeRequestPatch: false },
      })] as const];
    }));
    useSourceControlProviderRegistry.setState({ byId, ordered: [...byId.values()], status: "ready", holdsList: true });
    useI18nStore.setState({ locale: changeRequestDiffUnavailableLocale, dictionary: french });
    setReady(true);
  }, []);

  if (!ready) return null;

  return (
    <I18nProvider>
      <div style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-start",
        gap: 12,
        padding: 16,
        width: changeRequestDiffUnavailableFixtureWidth,
      }}>
        {changeRequestDiffUnavailableStates.map(({ id, width, height, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", flexDirection: "column", width, height }}>
            <ChangeRequestDiffUnavailable provider={props.provider} className={props.className} />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
