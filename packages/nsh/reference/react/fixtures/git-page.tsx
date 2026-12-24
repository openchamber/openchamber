import { useLayoutEffect, useState } from "react";

import { GitPage } from "@/components/sections/git-identities/GitPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useGitIdentitiesStore } from "@/stores/useGitIdentitiesStore";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { createWebAPIs } from "../../../../web/src/api/index";

import { GIT_PAGE_DEFAULT_ID, gitPageGlobalIdentity, gitPageProfiles, gitPageStates } from "../../../src/ui/git-page.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const done = () => Promise.resolve(true);

const send = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  return url.includes("/api/config/settings") ? Response.json({}) : send(input, init);
};

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of gitPageStates) {
    const frame = fixture.querySelector(`[data-testid="${id}-frame"]`);
    const list = frame?.querySelector('[role="button"][tabindex="0"]')?.parentElement;
    if (!list) continue;
    list.setAttribute("data-testid", id);
    const rows = list.querySelectorAll(':scope > [role="button"][tabindex="0"]');
    const ids = ["global", ...gitPageProfiles.map((profile) => profile.id)];
    rows.forEach((row, index) => {
      const rowID = `${id}-row-${ids[index] ?? index}`;
      row.setAttribute("data-testid", rowID);
      row.querySelector(".truncate")?.setAttribute("data-testid", `${rowID}-name`);
      row.querySelector("button")?.setAttribute("data-testid", `${rowID}-more`);
    });
  }
};

export function GitPageFixture() {
  const [api] = useState(() => createWebAPIs());
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useGitIdentitiesStore.setState({
      profiles: gitPageProfiles,
      globalIdentity: gitPageGlobalIdentity,
      defaultGitIdentityId: GIT_PAGE_DEFAULT_ID,
      loadProfiles: done,
      loadGlobalIdentity: done,
      loadDefaultGitIdentityId: done,
      setDefaultGitIdentityId: done,
      deleteProfile: done,
    });
    const github = { provider: "github", instance: "github.com" };
    const status = { ...github, status: "disconnected" as const, connected: false as const, accounts: [] };
    useSourceControlAuthStore.setState({
      entries: { [getSourceControlAuthKey(github)]: { status, isLoading: false, hasChecked: true } },
      refreshIdentityAccounts: () => Promise.resolve(),
    });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <PortalsInFixture />
          <Tagger apply={tagAll} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {gitPageStates.map(({ id, width, height, direction }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
                <GitPage />
              </div>
            ))}
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
