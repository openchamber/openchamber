import { GitHubComAccountSection } from "@/components/sections/openchamber/GitHubComAccountSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { GITHUB_SOURCE_CONTROL_IDENTITY } from "@/lib/source-control/identity";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";

import { gitHubComAccountSectionStates, gitHubFixtureStatus } from "../../../src/ui/git-hub-com-account-section.states";
import { Tagger } from "./tag";

useSourceControlAuthStore.setState({
  entries: { [getSourceControlAuthKey(GITHUB_SOURCE_CONTROL_IDENTITY)]: { status: gitHubFixtureStatus, isLoading: false, hasChecked: true } },
});

const BUTTONS: Array<[string, string]> = [
  ["Use", "use-account-two"],
  ["Re-authenticate", "reauthenticate-account-two"],
  ["Remove", "remove-account-one"],
  ["Add account", "connect"],
  ["Disable", "remove-account-two"],
];

export function GitHubComAccountSectionFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {gitHubComAccountSectionStates.map(({ id, width, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <GitHubComAccountSection />
            </div>
          ))}
          <Tagger
            apply={(root) => {
              for (const { id } of gitHubComAccountSectionStates) {
                const section = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
                if (!section) continue;
                section.setAttribute("data-testid", id);
                const buttons = [...section.querySelectorAll("button")];
                for (const [text, name] of BUTTONS) {
                  buttons.find((button) => button.textContent?.trim() === text)?.setAttribute("data-testid", `${id}-${name}`);
                }
              }
            }}
          />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
