import { computed, signal, Text, View } from "nsh";

import { isSatelliteFresh, satelliteTone, signInHostOf } from "@/components/sections/machines/satellite-readiness";
import type { Machine, SatelliteProject } from "@/lib/locations/nodes-api";
import { captureRuntimeInstance } from "@/lib/runtime-switch";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { textDirection } from "./composer-context-model";
import { SettingsInfoHint } from "./settings-info-hint";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type MachineRequestErrorText = { text: string; diagnostic?: string };

export type SatelliteProjectsProps = {
  machine: Machine;
  onChange: (id: string, change: (previous: Machine | undefined) => Machine | null | undefined) => void;
  unbindSatelliteProject?: (id: string, identity: string) => Promise<{ satellite: SatelliteProject[] }>;
  machineRequestErrorText?: (failure: Error) => MachineRequestErrorText;
  browserCanOpen?: (url: string) => boolean;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

type SatelliteState = SatelliteProject["state"] | "stale";

const projectState = (project: SatelliteProject, now: number): SatelliteState =>
  project.state === "ready" && !isSatelliteFresh(project, now) ? "stale" : project.state;

const toneClass = (state: SatelliteState) => satelliteTone[state].replace(/\[var\(--([a-z0-9-]+)\)\]/g, "$1");

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

export function SatelliteProjects(props: SatelliteProjectsProps) {
  const removing = signal<string | null>(null);
  const projects = computed(() => [...new Map(props.machine.satellite.map((project) => [project.identity, project])).values()]);
  const tabUrl = () => {
    const directUrl = props.machine.routes.find((route) => route.kind === "direct")?.url ?? undefined;
    return directUrl && props.browserCanOpen?.(directUrl) ? directUrl : undefined;
  };

  const unbind = async (identity: string) => {
    const request = props.unbindSatelliteProject;
    if (removing() || !request) return;
    const id = props.machine.id;
    const onChange = props.onChange;
    const isCurrentRuntime = captureRuntimeInstance();
    removing.set(identity);
    try {
      const { satellite } = await request(id, identity);
      if (isCurrentRuntime()) onChange(id, (previous) => previous && { ...previous, satellite });
    } catch (failure) {
      if (!isCurrentRuntime()) return;
      const { text, diagnostic } = props.machineRequestErrorText?.(failure instanceof Error ? failure : new Error(String(failure))) ?? { text: t("settings.machines.requestFailed") };
      toast.error(text, { description: diagnostic });
    } finally {
      removing.set(null);
    }
  };

  return (
    <If when={projects().length > 0}>
      <View testID={props.testID} class="gap-1.5">
        <View class="min-h-6 flex-row items-center gap-1.5">
          <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-muted-foreground">{t("settings.machines.satellite.title")}</Text>
          <SettingsInfoHint>{t("settings.machines.satellite.info")}</SettingsInfoHint>
        </View>
        <Each of={projects()} key={(project) => project.identity}>
          {(project) => {
            const rowID = () => sub(props.testID, project().identity);
            const state = computed(() => projectState(project(), Date.now()));
            const refused = computed(() => (state() === "files_refused" ? project().refusedFiles ?? [] : []));
            return (
              <View testID={rowID()} class="flex-row items-start gap-2">
                <View class="min-w-0 flex-1 gap-0.5">
                  <View class="flex-row items-center gap-2">
                    <Text class="min-w-0 shrink truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" style={{ direction: "ltr" }} tooltip={<TooltipContent><Text>{project().identity}</Text></TooltipContent>}>
                      {project().identity}
                    </Text>
                    <View testID={sub(rowID(), "state")} class={cx("shrink-0 rounded px-1.5", toneClass(state()))}>
                      <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t(`settings.machines.satellite.state.${state()}`)}</Text>
                    </View>
                  </View>
                  <If when={project().files.length > 0}>
                    <Text testID={sub(rowID(), "files")} class={`truncate ${META} text-muted-foreground`} style={{ direction: "ltr" }} tooltip={<TooltipContent><Text>{project().files.join(", ")}</Text></TooltipContent>}>
                      {project().files.join(", ")}
                    </Text>
                  </If>
                  <If when={project().state === "needs_sign_in"}>
                    <View testID={sub(rowID(), "sign-in")} class={`flex-row flex-wrap items-center gap-x-2 ${META} text-status-warning-text`}>
                      <Text class="min-w-0 max-w-full shrink">{t("settings.machines.satellite.signIn", { host: signInHostOf(project().identity), machine: props.machine.name })}</Text>
                      <If when={tabUrl()}>
                        {(url) => (
                          <Button
                            testID={sub(rowID(), "open-tab")}
                            variant="link"
                            size="xs"
                            class="h-auto px-0"
                            onPress={() => (props.openExternalUrl ?? openUrl)(url())}
                            label={t("settings.machines.openTab")}
                          />
                        )}
                      </If>
                    </View>
                  </If>
                  <If when={project().state === "failed" ? project().error : null}>
                    {(error) => (
                      <Text testID={sub(rowID(), "error")} class={`break-words ${META} text-muted-foreground`} style={{ direction: "ltr" }}>
                        {error()}
                      </Text>
                    )}
                  </If>
                  <Each of={refused()} key={(file) => file.path}>
                    {(file) => {
                      const refusal = () => `${file().path}: ${file().code === "insecure_route" ? t("machineWork.send.insecureRoute", { machine: props.machine.name }) : file().reason}`;
                      return (
                        <Text testID={sub(rowID(), `refused-${file().path}`)} class={`truncate ${META} text-muted-foreground`} style={{ direction: textDirection(refusal()) }} tooltip={<TooltipContent><Text>{refusal()}</Text></TooltipContent>}>
                          {refusal()}
                        </Text>
                      );
                    }}
                  </Each>
                </View>
                <Button
                  testID={sub(rowID(), "stop")}
                  size="xs"
                  variant="ghost"
                  class="shrink-0 font-normal"
                  disabled={removing() !== null || state() === "removing"}
                  accessibilityLabel={t("settings.machines.satellite.unbind", { project: project().identity })}
                  onPress={() => void unbind(project().identity)}
                  label={t("settings.machines.satellite.stop")}
                />
              </View>
            );
          }}
        </Each>
      </View>
    </If>
  );
}
