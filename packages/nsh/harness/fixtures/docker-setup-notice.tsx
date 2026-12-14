import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { DockerSetupNotice } from "../../src/ui/docker-setup-notice";
import { dockerSetupNoticeColumns, failedJob, FAILURE_OUTPUT, FIXTURE_COLUMN_WIDTH, FIXTURE_LOCALE } from "../../src/ui/docker-setup-notice.states";
import { probe } from "../probe";

export function DockerSetupNoticeFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(host.params.locale === "en");
  if (!ready()) void showLocale(FIXTURE_LOCALE).then((loaded) => ready.set(loaded));
  const pending = <T,>() => new Promise<T>(() => {});

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <If when={ready()}>
        <View testID="docker-setup-notice-matrix" class="flex-row items-start gap-3">
          {dockerSetupNoticeColumns.map((column) => (
            <View class="items-start gap-3" style={{ width: FIXTURE_COLUMN_WIDTH }}>
              {column.map(({ id, width, direction, props }) => (
                <View testID={`${id}-frame`} class="shrink-0" style={{ width, direction }}>
                  <DockerSetupNotice
                    testID={id}
                    {...props}
                    onRecheck={probe(`${id}:onRecheck`)}
                    openExternalUrl={(url) => probe(`${id}:link:${url}`)()}
                    copyTextToClipboard={async (command) => {
                      probe(`${id}:copy:${command}`)();
                      return { ok: host.params.copy !== "fail" };
                    }}
                    startDockerSetup={async (action) => {
                      probe(`${id}:start:${action}`)();
                      if (action === "start_colima") return pending();
                      if (action === "start_desktop") return { refusal: () => t("spaces.failure.dockerSetupNotOffered") };
                      if (action === "install_cli") return { job: failedJob(action, FAILURE_OUTPUT) };
                      return { job: { action, running: true, failure: null } };
                    }}
                    readDockerSetupJob={async (abort) => {
                      probe(`${id}:poll`)();
                      if (id === "docker-setup-notice-install-all") {
                        if (host.params.poll === "complete") return null;
                        if (host.params.poll === "lost") throw new Error("Fixture host disconnected");
                        if (host.params.poll === "failed") return failedJob("install_all", FAILURE_OUTPUT);
                        if (host.params.poll === "running") return { action: "install_all", running: true, failure: null };
                      }
                      return new Promise((_, reject) => abort.addEventListener("abort", () => reject(abort.reason), { once: true }));
                    }}
                  />
                </View>
              ))}
            </View>
          ))}
        </View>
      </If>
    </View>
  );
}
