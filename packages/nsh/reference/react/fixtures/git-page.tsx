import { useLayoutEffect, useState } from "react";

import { GitPage } from "@/components/sections/git-identities/GitPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useGitIdentitiesStore } from "@/stores/useGitIdentitiesStore";
import { useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { createWebAPIs } from "../../../../web/src/api/index";

import { GIT_PAGE_DEFAULT_ID, gitPageGlobalIdentity, gitPageProfiles, gitPageStates } from "../../../src/ui/git-page.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const done = () => Promise.resolve(true);

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of gitPageStates) {
    const frame = fixture.querySelector(`[data-testid="${id}-frame"]`);
    const rows = frame?.querySelectorAll('[role="button"][tabindex="0"]');
    if (!rows || rows.length === 0) continue;
    const list = rows[0]?.parentElement;
    list?.setAttribute("data-testid", id);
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
    useSourceControlAuthStore.setState({ refreshIdentityAccounts: () => Promise.resolve() });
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
