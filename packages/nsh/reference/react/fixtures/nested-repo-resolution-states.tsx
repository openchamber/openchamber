import { useState } from "react";
import { NestedRepoResolutionStates } from "@/components/views/git/NestedRepoResolutionStates";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { createWebAPIs } from "../../../../web/src/api";

import {
  nestedRepoResolutionFrameHeight,
  nestedRepoResolutionLocale,
  nestedRepoResolutionRows,
} from "../../../src/ui/nested-repo-resolution-states.states";
import { Tagger } from "./tag";

type Frame = (typeof nestedRepoResolutionRows)[number][number];

function tag(root: HTMLElement) {
  for (const { id } of nestedRepoResolutionRows.flat()) {
    const panel = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!panel) continue;

    panel.setAttribute("data-testid", id);
    panel.querySelector(':scope > svg:has(use[href="#oc-git-branch"])')?.setAttribute("data-testid", `${id}-icon`);
    panel.querySelector(":scope > p:first-of-type")?.setAttribute("data-testid", `${id}-title`);
    panel.querySelector(":scope > p:nth-of-type(2)")?.setAttribute("data-testid", `${id}-description`);

    const button = panel.querySelector(":scope > button");
    const retryIcon = button?.querySelector('svg:has(use[href="#oc-refresh"])');
    if (retryIcon) {
      button?.setAttribute("data-testid", `${id}-retry`);
      retryIcon.setAttribute("data-testid", `${id}-retry-icon`);
    } else {
      button?.setAttribute("data-testid", `${id}-initialize`);
    }
  }
}

function ResolutionFrame({ id, width, height = nestedRepoResolutionFrameHeight, direction, props, footer }: Frame) {
  const { t } = useI18n();

  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
      <NestedRepoResolutionStates
        {...props}
        onRetryDiscovery={() => undefined}
        emptyStateFooter={footer ? (
          <p data-testid={`${id}-footer`} className="typography-meta mt-2 text-muted-foreground">
            {t("gitView.empty.worktreeFeaturesUnavailable")}
          </p>
        ) : undefined}
      />
    </div>
  );
}

export function NestedRepoResolutionStatesFixture() {
  const [apis] = useState(() => {
    useI18nStore.setState({ locale: nestedRepoResolutionLocale, dictionary: dict });
    useDirectoryStore.setState({ homeDirectory: "/home/user" });
    return createWebAPIs();
  });

  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={apis}>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {nestedRepoResolutionRows.map((row) => (
            <div key={row[0].id} style={{ display: "flex", gap: 12 }}>
              {row.map((state) => <ResolutionFrame key={state.id} {...state} />)}
            </div>
          ))}
        </div>
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}
