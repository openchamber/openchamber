import { useLayoutEffect, useState } from "react";

import { GitSettings } from "@/components/sections/openchamber/GitSettings";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { getFilesViewShowGitignored, setFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { invalidateSettingsCache } from "@/lib/persistence";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { gitSettingsCases, gitSettingsFrames } from "../../../src/ui/git-settings.states";
import type { GitSettingsState } from "../../../src/ui/git-settings.states";
import { stubGitSettingsRequests } from "../../../units/git-settings/fixture-settings";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const frame of root.querySelectorAll<HTMLElement>('[data-testid^="git-settings-"][data-testid$="-frame"]')) {
    const id = frame.dataset.testid?.slice(0, -"-frame".length);
    if (!id) continue;
    frame.querySelector("section")?.setAttribute("data-testid", id);
    frame.querySelector('[data-settings-item="git.changes-view"]')?.setAttribute("data-testid", `${id}-changes-view`);
    frame.querySelector('[role="radiogroup"]')?.setAttribute("data-testid", `${id}-modes`);
    const radios = frame.querySelectorAll('[role="radio"]');
    const controls = [
      ["flat", radios[0]],
      ["tree", radios[1]],
      ["gitmoji", frame.querySelector('[data-settings-item="git.gitmoji"] [role="checkbox"]')],
      ["gitignored", frame.querySelector('[data-settings-item="git.gitignored-files"] [role="checkbox"]')],
    ] as const;
    for (const [part, control] of controls) {
      control?.setAttribute("data-testid", `${id}-${part}-control`);
      control?.closest('div[role="button"]')?.setAttribute("data-testid", `${id}-${part}`);
    }
  }
}

function GitSettingsFrames({ frames }: { frames: readonly GitSettingsState[] }) {
  const state = frames[0];
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const config = useConfigStore.getState();
    const ui = useUIStore.getState();
    const gitignored = getFilesViewShowGitignored();
    const stopRequests = stubGitSettingsRequests(state);
    invalidateSettingsCache();
    useConfigStore.setState({ settingsGitmojiEnabled: state.initial.gitmojiEnabled ?? false });
    useUIStore.setState({ gitChangesViewMode: state.initial.gitChangesViewMode ?? "flat" });
    setFilesViewShowGitignored(state.initial.filesViewShowGitignored ?? false, { persist: false });

    let active = true;
    if (useI18nStore.getState().locale === state.locale) {
      setReady(true);
    } else {
      void useI18nStore.getState().setLocale(state.locale).then(() => {
        if (active) setReady(true);
      });
    }
    return () => {
      active = false;
      stopRequests();
      useConfigStore.setState({ settingsGitmojiEnabled: config.settingsGitmojiEnabled });
      useUIStore.setState({ gitChangesViewMode: ui.gitChangesViewMode });
      setFilesViewShowGitignored(gitignored, { persist: false });
    };
  }, [state]);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div className="bg-background text-foreground antialiased" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {frames.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            {ready ? <GitSettings /> : null}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

export function GitSettingsFixture() {
  return <GitSettingsFrames frames={gitSettingsFrames} />;
}

export const gitSettingsFixtures = gitSettingsCases.map((state) => [
  state.id,
  () => <GitSettingsFrames frames={[state]} />,
] as const);
