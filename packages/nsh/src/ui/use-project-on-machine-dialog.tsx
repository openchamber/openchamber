import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";

import type { ProjectUseNext } from "@/components/machine-work/machineWorkDialogState";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import type { CarryCandidate, matchProjectOnMachine, sendProjectToMachine } from "@/lib/locations/machine-work-api";
import type { bindSatelliteProject, SatelliteProject } from "@/lib/locations/nodes-api";
import type { NodeMark } from "@/lib/locations/nodes-store";
import { normalizePath } from "@/lib/pathNormalization";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { MachinePicker } from "./machine-picker";
import { Radio } from "./radio";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { Switch } from "./switch";

type ProjectMatch = Awaited<ReturnType<typeof matchProjectOnMachine>>;
type SendResult = Awaited<ReturnType<typeof sendProjectToMachine>>;
type SatelliteAnswer = Awaited<ReturnType<typeof bindSatelliteProject>>;
type SendTarget = Parameters<typeof sendProjectToMachine>[1]["target"];

export type SendProjectChoices = ProjectMatch & { files: CarryCandidate[]; truncated: boolean };

export type MoveSessionDialog = { kind: "move-session"; sessionId: string; title: string; machineId: string; source?: string | null };

export type UseProjectOnMachineDialogProps = {
  directory: string;
  label: string;
  machineId?: string | null;
  next?: ProjectUseNext;
  onClose: () => void;
  machines?: readonly NodeMark[];
  filesAllowed?: boolean;
  matchProjectOnMachine?: (machineId: string, directory: string, signal?: AbortSignal) => Promise<ProjectMatch>;
  readCarryCandidates?: (directory: string, signal?: AbortSignal) => Promise<{ files: CarryCandidate[]; truncated: boolean }>;
  sendProjectToMachine?: (machineId: string, body: { directory: string; files: string[]; target: SendTarget }) => Promise<SendResult>;
  bindSatelliteProject?: (machineId: string, input: { directory: string; files: string[] }) => Promise<SatelliteAnswer>;
  satelliteProjects?: (machineId: string) => readonly SatelliteProject[] | undefined;
  satelliteError?: Error | null;
  machineRequestErrorText?: (error: Error) => string;
  openMachineWorkDialog?: (dialog: MoveSessionDialog) => void;
  onPreparingChange?: (preparing: boolean) => void;
  testID?: string;
};

type Sent = { key: string; written: number; kept: string[] };

const CHOICE_ROW = "min-w-0 flex-row items-center gap-2 py-1";

const LABEL = "text-[13.5px] leading-[20px]";

const META = "text-[12.5px] leading-[18px]";

const MICRO = "text-[12px] leading-[17px]";

const formatSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${Math.ceil(bytes / 1024)} KB`);

type CodedError = Error & { readonly code?: string };

const hasCode = (error: CodedError | null, code: string): boolean => error?.code === code;

const directoryKey = (machineId: string, machinePath: string): string => {
  const path = machinePath.replace(/\\/g, "/");
  return `/nodes/${machineId}${path.startsWith("/") ? path : `/${path}`}`;
};

const defaultPicks = (target: string, files: readonly CarryCandidate[]): ReadonlySet<string> =>
  new Set(target === "clone" ? files.filter((file) => file.suggested).map((file) => file.path) : []);

const isPreparing = (project: SatelliteProject) => project.state === "unknown" || project.state === "cloning" || project.state === "sending_files";

export function UseProjectOnMachineDialog(props: UseProjectOnMachineDialogProps) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const machines = () => props.machines ?? [];
  const filesAllowed = () => props.filesAllowed ?? false;
  const chosenId = signal<string | null>(props.machineId ?? null);
  const machine = computed(() => machines().find((entry) => entry.id === chosenId()) ?? null);

  const loadedFor = signal<{ machineId: string; directory: string; choices: SendProjectChoices } | null>(null);
  const target = signal("clone");
  const picked = signal<ReadonlySet<string>>(new Set());
  const error = signal<CodedError | null>(null);
  const machineKey = computed(() => machine()?.id ?? null);
  effect(() => {
    const id = machineKey();
    const directory = props.directory;
    const match = props.matchProjectOnMachine;
    const candidates = props.readCarryCandidates;
    if (!id || !match || !candidates) return;
    const controller = new AbortController();
    loadedFor.set(null);
    error.set(null);
    void Promise.all([match(id, directory, controller.signal), candidates(directory, controller.signal)]).then(([found, carry]) => {
      if (controller.signal.aborted) return;
      loadedFor.set({ machineId: id, directory, choices: { ...found, files: carry.files, truncated: carry.truncated } });
      const defaultTarget = found.checkouts[0]?.directory ?? "clone";
      target.set(defaultTarget);
      picked.set(defaultPicks(defaultTarget, carry.files));
    }, (failure: Error) => {
      if (!controller.signal.aborted) error.set(failure instanceof Error ? failure : new Error(String(failure)));
    });
    return () => controller.abort();
  });
  const loaded = () => {
    const current = loadedFor();
    return current && current.machineId === machineKey() && current.directory === props.directory ? current.choices : null;
  };
  const selectTarget = (directory: string) => {
    const choices = loaded();
    if (target() === directory || !choices) return;
    target.set(directory);
    picked.set(defaultPicks(directory, choices.files));
  };

  const keep = signal(false);
  const busy = signal(false);
  const sent = signal<Sent | null>(null);
  const satellite = signal<SatelliteProject | null>(null);
  const preparing = () => {
    const project = satellite();
    return project !== null && isPreparing(project);
  };
  effect(() => {
    const waiting = preparing();
    untracked(() => props.onPreparingChange?.(waiting));
  });
  cleanup(() => untracked(() => props.onPreparingChange?.(false)));
  const latestSatellite = computed(() => {
    const id = machineKey();
    const identity = satellite()?.identity;
    if (!id || !identity) return undefined;
    return props.satelliteProjects?.(id)?.find((entry) => entry.identity === identity);
  });
  effect(() => {
    const latest = latestSatellite();
    if (latest && !isPreparing(latest)) satellite.set(latest);
  });

  const projectId = select(useProjectsStore, (state) => state.projects.find((project) => normalizePath(project.path) === normalizePath(props.directory))?.id ?? null);
  const refusal = () => hasCode(error(), "insecure_route");
  const keyChanged = () => loaded()?.fileSealError === "machine_key_changed" || hasCode(error(), "machine_key_changed");
  const routeIsSecure = () => loaded()?.routeIsSecure === true && !refusal() && !keyChanged();
  const canSendFiles = () => filesAllowed() && routeIsSecure();
  const noCheckoutYet = () => {
    const choices = loaded();
    return Boolean(choices?.kept && choices.checkouts.length === 0);
  };
  const setMachine = (entry: NodeMark | null) => {
    keep.set(false);
    error.set(null);
    chosenId.set(entry?.id ?? null);
  };

  const captureContinue = () => {
    const { next, openMachineWorkDialog, onClose } = props;
    const project = projectId();
    return (id: string, key: string, openDraft = false) => {
      if (next?.kind === "move") {
        openMachineWorkDialog?.({ kind: "move-session", sessionId: next.sessionId, title: next.title, machineId: id });
        return true;
      }
      if (next?.kind === "draft") {
        const draft = useSessionUIStore.getState().newSessionDraft;
        if (draft?.open && draft.draftId === next.draftId && !draft.pendingWorktreeRequestId && !draft.bootstrapPendingDirectory) {
          useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: next.projectId, directoryOverride: key }, { force: true });
          onClose();
          return true;
        }
      }
      if (!openDraft) return false;
      onClose();
      guardGuestPageLeave(() => {
        useUIStore.getState().closeMainSurfaces();
        if (project) useProjectsStore.getState().setActiveProjectIdOnly(project);
        useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project, directoryOverride: key });
      });
      return true;
    };
  };

  const submit = async () => {
    const current = machine();
    const choices = loaded();
    if (!current || current.reach !== "online" || !choices || busy()) return;
    if (noCheckoutYet()) {
      satellite.set({ identity: choices.identity, state: "unknown", directory: null, fetchedAt: null, error: null, files: [] });
      return;
    }
    const isCurrentRuntime = captureRuntimeInstance();
    const continueThere = captureContinue();
    busy.set(true);
    error.set(null);
    try {
      const files = canSendFiles() ? Array.from(picked()) : [];
      if (keep() && !choices.kept) {
        const bind = props.bindSatelliteProject;
        if (!bind) return;
        const result = await bind(current.id, { directory: props.directory, files });
        if (!isCurrentRuntime()) return;
        const project = result.satellite.find((entry) => entry.identity === choices.identity);
        if (!project) throw new Error("The machine did not return the project it keeps");
        if (project.state === "ready" && project.directory && !project.keptFiles?.length && continueThere(current.id, directoryKey(current.id, project.directory))) return;
        satellite.set(project);
        return;
      }
      const send = props.sendProjectToMachine;
      if (!send) return;
      const chosen = target();
      const result = await send(current.id, {
        directory: props.directory,
        files: choices.kept ? [] : files,
        target: chosen === "clone" ? { kind: "clone" } : { kind: "existing", directory: chosen },
      });
      if (!isCurrentRuntime()) return;
      if (result.kept.length > 0 || !continueThere(current.id, result.key)) sent.set(result);
    } catch (failure) {
      if (isCurrentRuntime()) error.set(failure instanceof Error ? failure : new Error(String(failure)));
    } finally {
      busy.set(false);
    }
  };

  const togglePick = (file: string, on: boolean) => {
    const next = new Set(picked());
    if (on) next.add(file);
    else next.delete(file);
    picked.set(next);
  };

  const setKeep = (on: boolean) => {
    if (on && target() === "clone" && (loaded()?.checkouts.length ?? 0) > 0) picked.set(new Set());
    keep.set(on);
  };

  const insecureText = () => {
    const current = machine();
    return current ? t("machineWork.send.insecureRoute", { machine: current.name }) : "";
  };
  const unavailableText = () => {
    const current = machine();
    if (keyChanged() && current) return t("machineWork.send.keyChanged", { machine: current.name });
    if (loaded()?.fileSealError === "unavailable") return t("machineWork.failed");
    return insecureText();
  };
  const failureText = () => {
    const failure = error();
    if (!failure || refusal()) return null;
    if (keyChanged()) return loaded() ? null : unavailableText();
    return props.machineRequestErrorText?.(failure) ?? t("machineWork.failed");
  };
  const readyKey = () => {
    const done = sent();
    if (done) return done.key;
    const project = satellite();
    const current = machine();
    return project?.state === "ready" && project.directory && current ? directoryKey(current.id, project.directory) : null;
  };
  const keptFiles = () => sent()?.kept ?? satellite()?.keptFiles ?? [];

  const body = () => {
    const current = machine();
    const key = readyKey();
    const project = satellite();
    const choices = loaded();
    if (key && current) {
      const done = sent();
      return (
        <View testID={testID("ready")} class="flex-row items-start gap-2">
          <Icon name="check" class="mt-0.5 size-4 shrink-0 text-status-success-text" />
          <View class="min-w-0 flex-1">
            <Text class={LABEL}>
              {done && done.written > 0 && done.kept.length === 0
                ? t("machineWork.send.readyWithFiles", { machine: current.name })
                : t("machineWork.send.ready", { machine: current.name })}
            </Text>
            {keptFiles().length > 0 ? (
              <Text class={`wrap-anywhere text-muted-foreground ${META}`}>
                {keptFiles().length === 1
                  ? t("machineWork.send.keptFile", { machine: current.name, files: keptFiles().join(", ") })
                  : t("machineWork.send.keptFiles", { machine: current.name, count: keptFiles().length, files: keptFiles().join(", ") })}
              </Text>
            ) : null}
          </View>
        </View>
      );
    }
    if (project) {
      return (
        <View testID={testID("satellite")} accessibilityLiveRegion="polite" class={`gap-1 text-muted-foreground ${META}`}>
          <Text>{preparing() && current ? t("machineWork.send.preparing", { machine: current.name }) : translate(`settings.machines.satellite.state.${project.state}`)}</Text>
          {project.error ? <Text>{project.error}</Text> : null}
          {(project.refusedFiles ?? []).map(({ path, reason, code }, index) => (
            <Text testID={testID(`refused-${index}`)}>{`${path}: ${code === "insecure_route" ? insecureText() : reason}`}</Text>
          ))}
          {props.satelliteError ? <Text>{t("settings.machines.requestFailed")}</Text> : null}
        </View>
      );
    }
    if (!current) return <MachinePicker onPick={setMachine} machines={machines()} />;
    if (!choices) {
      return (
        <View testID={testID("loading")} class="min-h-24 items-center justify-center">
          {error() ? null : <Spinner accessibilityLabel={t("machineWork.loading")} />}
        </View>
      );
    }
    return (
      <View class="gap-4">
        <View class="gap-1">
          {choices.checkouts.length > 0 ? <Text class={`text-muted-foreground ${META}`}>{t("machineWork.send.exists", { machine: current.name })}</Text> : null}
          {choices.kept ? <Text class={`text-muted-foreground ${META}`}>{t("machineWork.send.alreadyKept", { machine: current.name })}</Text> : (
            <>
              <View role="group" focusable={false} class={`flex-row items-center justify-between gap-2 ${LABEL}`} onPress={busy() ? undefined : () => setKeep(!keep())}>
                <Text class="min-w-0 flex-1">{t("machineWork.send.keep")}</Text>
                <Switch
                  testID={testID("keep")}
                  label={t("machineWork.send.keep")}
                  checked={keep()}
                  onChange={setKeep}
                  disabled={busy()}
                />
              </View>
              <Text class={`text-muted-foreground ${META}`}>{t("machineWork.send.keepHint")}</Text>
            </>
          )}
        </View>
        {noCheckoutYet() ? null : (
          <View class="gap-1">
            <Text role="header" class={`text-muted-foreground ${META}`}>{t("machineWork.send.where")}</Text>
            {choices.checkouts.map((checkout, index) => (
              <View role="group" focusable={false} class={CHOICE_ROW} onPress={busy() || keep() ? undefined : () => selectTarget(checkout.directory)}>
                <Radio
                  testID={testID(`checkout-${index}`)}
                  checked={!keep() && target() === checkout.directory}
                  onChange={() => selectTarget(checkout.directory)}
                  disabled={busy() || keep()}
                  accessibilityLabel={checkout.directory}
                />
                <Text tooltip={rowTooltip(checkout.directory)} class={`min-w-0 shrink truncate ${LABEL}`} style={{ direction: "ltr" }}>{checkout.directory}</Text>
              </View>
            ))}
            {choices.checkouts.length > 0 && !choices.kept ? (
              <View role="group" focusable={false} class={CHOICE_ROW} onPress={busy() || keep() ? undefined : () => selectTarget("clone")}>
                <Radio
                  testID={testID("clone")}
                  checked={!keep() && target() === "clone"}
                  onChange={() => selectTarget("clone")}
                  disabled={busy() || keep()}
                  accessibilityLabel={t("machineWork.send.freshClone")}
                />
                <Text class={LABEL}>{t("machineWork.send.freshClone")}</Text>
              </View>
            ) : choices.checkouts.length === 0 ? (
              <Text class={`text-muted-foreground ${META}`}>{t("machineWork.send.cloneHint", { machine: current.name, repository: choices.identity })}</Text>
            ) : null}
          </View>
        )}
        {choices.kept ? null : (
          <View class="gap-1">
            <Text role="header" class={`text-muted-foreground ${META}`}>{t("machineWork.send.files")}</Text>
            {choices.files.length === 0 ? (
              <Text class={`text-muted-foreground ${META}`}>{t("machineWork.send.noFiles")}</Text>
            ) : (
              <ScrollableOverlay outerClass="max-h-44" class="flex-col" disableHorizontal>
                {choices.files.map((file, index) => (
                  <View role="group" focusable={false} class={CHOICE_ROW} onPress={busy() || !canSendFiles() ? undefined : () => togglePick(file.path, !picked().has(file.path))}>
                    <Checkbox
                      testID={testID(`file-${index}`)}
                      checked={canSendFiles() && picked().has(file.path)}
                      onChange={(on) => togglePick(file.path, on)}
                      disabled={busy() || !canSendFiles()}
                      ariaLabel={file.path}
                    />
                    <Text tooltip={rowTooltip(file.path)} class={`min-w-0 flex-1 truncate ${LABEL}`} style={{ direction: "ltr" }}>{file.path}</Text>
                    <Text class={`shrink-0 text-muted-foreground ${MICRO}`}>{formatSize(file.size)}</Text>
                  </View>
                ))}
              </ScrollableOverlay>
            )}
            {choices.truncated ? <Text class={`text-muted-foreground ${META}`}>{t("machineWork.send.filesTruncated")}</Text> : null}
            {!filesAllowed() ? <Text class={`text-muted-foreground ${META}`}>{t("settings.machines.satellite.filesBlocked")}</Text>
              : !routeIsSecure() ? <Text testID={testID("unavailable")} class={`text-status-warning-text ${META}`}>{unavailableText()}</Text>
                : picked().size > 0 ? <Text class={`text-muted-foreground ${META}`}>{t("machineWork.send.filesNote")}</Text> : null}
          </View>
        )}
      </View>
    );
  };

  const footer = () => {
    const current = machine();
    const key = readyKey();
    if (satellite() || key) {
      return (
        <>
          <Button testID={testID("close")} variant="outline" onPress={props.onClose} label={t("machineWork.close")} />
          {key && current ? (
            <Button
              testID={testID("open")}
              onPress={() => captureContinue()(current.id, key, true)}
              label={props.next?.kind === "move" ? t("machineWork.move.submit") : t("machineWork.send.openThere")}
            />
          ) : null}
        </>
      );
    }
    return (
      <>
        <Button
          testID={testID("back")}
          variant="outline"
          disabled={busy()}
          onPress={() => (current ? setMachine(null) : props.onClose())}
          label={current ? t("machineWork.back") : t("machineWork.close")}
        />
        {current ? (
          <Button
            testID={testID("submit")}
            onPress={() => void submit()}
            disabled={busy() || !loaded() || current.reach !== "online"}
            accessibilityLabel={t("machineWork.send.submit", { machine: current.name })}
          >
            {busy() ? <Spinner /> : null}
            <Text>{t("machineWork.send.submit", { machine: current.name })}</Text>
          </Button>
        ) : null}
      </>
    );
  };

  const title = () => {
    const current = machine();
    return current
      ? t("machineWork.send.titleTo", { project: props.label, machine: current.name })
      : t("machineWork.send.title", { project: props.label });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy()) props.onClose(); }}>
      <DialogContent testID={props.testID} class="sm:max-w-md" showCloseButton={!busy()}>
        <DialogHeader>
          <DialogTitle testID={testID("title")}>{title()}</DialogTitle>
          <DialogDescription>{t("machineWork.send.description")}</DialogDescription>
        </DialogHeader>
        {body()}
        <View
          testID={testID("status")}
         
          accessibilityLiveRegion="polite"
          class={`min-h-[1.125rem] ${META} ${failureText() ? "text-destructive" : "text-muted-foreground"}`}
        >
          {failureText() ? <Text>{failureText()}</Text> : busy() && machine() ? <Text>{t("machineWork.send.sending", { machine: machine()?.name ?? "" })}</Text> : null}
        </View>
        <DialogFooter>{footer()}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
