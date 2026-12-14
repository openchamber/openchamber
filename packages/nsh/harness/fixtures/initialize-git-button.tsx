import { host, platform, View } from "nsh";

import { OpencodeApiError } from "@/lib/opencode/client";

import { showLocale, t } from "../../src/lib/i18n";
import { InitializeGitButton } from "../../src/ui/initialize-git-button";
import {
  INITIALIZE_GIT_ERROR_TOAST,
  INITIALIZE_GIT_FAILURE_DETAIL,
  INITIALIZE_GIT_FIXTURE_LOCALE,
  INITIALIZE_GIT_HOME,
  initializeGitButtonStates,
} from "../../src/ui/initialize-git-button.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function InitializeGitButtonFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(INITIALIZE_GIT_FIXTURE_LOCALE);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {initializeGitButtonStates.map(({ id, width, direction, props, result }) => (
        <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
          <InitializeGitButton
            testID={id}
            {...props}
            homeDirectory={INITIALIZE_GIT_HOME}
            initializeGit={async (directory) => {
              probe(`init:${id}:${directory}`)();
              if (result === "missing-route") throw new OpencodeApiError("vcs.init", "Not found", { status: 404 });
              if (result === "failed") {
                throw new OpencodeApiError("vcs.init", INITIALIZE_GIT_FAILURE_DETAIL, { status: 404, tag: "LocationNotFoundError" });
              }
              if (result === undefined) await new Promise<never>(() => {});
            }}
            git={result === "success" ? {
              checkIsGitRepository: async (directory) => {
                probe(`recheck:${id}:${directory}`)();
                return true;
              },
            } : undefined}
            recheckRepository={result === "success" ? undefined : async (directory) => {
              probe(`recheck:${id}:${directory}`)();
              return false;
            }}
          />
        </View>
      ))}
      <Toaster
        closeLabel={t("dialog.common.actions.close")}
        testIDs={{ "toast-1": INITIALIZE_GIT_ERROR_TOAST }}
      />
    </View>
  );
}
