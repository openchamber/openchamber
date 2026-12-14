import { useLayoutEffect } from "react";

import { GitSidebarColumn } from "@/components/views/git/GitSidebarColumn";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useUIStore } from "@/stores/useUIStore";

import {
  gitSidebarColumnFixtureLocale,
  gitSidebarColumnFrameHeight,
  gitSidebarColumnSavedWidth,
  gitSidebarColumnStates,
} from "../../../src/ui/git-sidebar-column.states";

function Rows() {
  const { t } = useI18n();

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {gitSidebarColumnStates.map((state) => (
        <div
          key={state.id}
          dir={state.direction}
          data-testid={`${state.id}-frame`}
          ref={(el) => {
            const column = el?.firstElementChild;
            column?.setAttribute("data-testid", state.id);
            column?.lastElementChild?.setAttribute("data-testid", `${state.id}-grip`);
          }}
          className="flex bg-surface-muted"
          style={{ width: state.width, height: gitSidebarColumnFrameHeight }}
        >
          <GitSidebarColumn className="bg-background">
            {"empty" in state ? null : (
              <div className="p-3">
                <div data-testid={`${state.id}-content`} className="typography-ui-label w-fit">
                  {"file" in state ? state.file : t("gitView.changes.changedFilesAria")}
                </div>
              </div>
            )}
          </GitSidebarColumn>
          <div data-testid={`${state.id}-diff`} className="min-w-[360px] flex-1" />
        </div>
      ))}
    </div>
  );
}

export function GitSidebarColumnFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const { gitSidebarWidth } = useUIStore.getState();
    useI18nStore.setState({ locale: gitSidebarColumnFixtureLocale, dictionary: french });
    useUIStore.setState({ gitSidebarWidth: gitSidebarColumnSavedWidth });
    return () => {
      useI18nStore.setState({ locale, dictionary });
      useUIStore.setState({ gitSidebarWidth });
    };
  }, []);

  return (
    <I18nProvider>
      <Rows />
    </I18nProvider>
  );
}
