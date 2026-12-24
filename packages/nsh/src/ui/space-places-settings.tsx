import { effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { IMAGE_SETTLE_REFRESH_MS, nextDiskReadDelay } from "@/components/sections/openchamber/spacePlacesDisk";
import { reportSettingsSaveState } from "@/lib/persistence";
import { spaceAccessNoticeOf } from "@/lib/spaces/space-access";
import { runSpaceAction, spaceConditionOf } from "@/lib/spaces/space-repair";
import { providerGrantOf } from "@/lib/spaces/spaces-api";
import type { SpaceCleanUp, SpaceDisk, SpaceEntry, SpaceFailure, SpacePlace } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import { currentIntlLocale, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DockerSetupNotice } from "./docker-setup-notice";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { SettingsControlGroup, SettingsFieldRow } from "./settings-section";
import { SpaceRow } from "./space-row";
import type { SpaceRowProps } from "./space-row";
import { Spinner } from "./spinner";

type SaveState = "saving" | "saved" | "error";
type Failure = SpaceFailure | Error;

export type SpacePlacesHost = {
  listPlaces: (signal: AbortSignal) => Promise<readonly SpacePlace[]>;
  readDisk: (placeId: string, signal: AbortSignal) => Promise<SpaceDisk>;
  cleanUpDisk: (placeId: string) => Promise<SpaceCleanUp>;
  pullImage: (placeId: string) => Promise<SpaceDisk>;
  setMachine: (machine: string) => Promise<SpacePlace | null>;
  refreshJourney: () => Promise<void>;
  reportSaveState?: (state: SaveState) => void;
};

export type SpacePlacesSettingsProps = {
  host?: SpacePlacesHost;
  spaces?: readonly SpaceEntry[] | null;
  journeyError?: Error | null;
  failureText?: (failure: Failure, machine?: string) => string;
  diskSize?: (bytes: number) => string;
  testID?: string;
};

type Read<T> = { kind: "reading" } | { kind: "read"; value: T } | { kind: "failed"; error: Error };
type Mutation<T> = { kind: "idle" } | { kind: "working" } | { kind: "done"; value: T } | { kind: "failed"; error: Error };

const SSH_PLACE = "docker-ssh";
const META = "text-[12.5px] leading-[18px]";
const STATUS = `flex-row items-start gap-1.5 ${META}`;
const FIELD = "min-w-[224px] max-w-[384px] flex-1";

function readOnChange<T>(load: (abort: AbortSignal) => Promise<T> | undefined) {
  const turn = signal(0);
  const state = signal<Read<T>>({ kind: "reading" });
  const replace = (value: T) => state.set({ kind: "read", value });
  const fail = (error: Error) => state.set({ kind: "failed", error });
  effect(() => {
    turn();
    const controller = new AbortController();
    state.set({ kind: "reading" });
    load(controller.signal)?.then(
      (value) => { if (!controller.signal.aborted) replace(value); },
      (error: Error) => { if (!controller.signal.aborted) fail(error); },
    );
    return () => controller.abort();
  });
  return { state, replace, fail, retry: () => turn.update((current) => current + 1) };
}

const describeFailure = (failure: Failure) => t("spaces.failure.unexpected", {
  message: failure.message || (failure instanceof Error ? "" : failure.code),
});
const sizeInBytes = (bytes: number) => `${new NumberFormat(currentIntlLocale(), { maximumFractionDigits: 0 }).format(bytes)} B`;
const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;

function StatusLine(props: { tone: "ready" | "todo" | "busy" | "info"; label: string; testID?: string }) {
  return (
    <View class={STATUS} testID={props.testID} accessibilityLiveRegion="polite">
      {props.tone === "busy" ? (
        <Spinner class="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        <Icon
          name={props.tone === "ready" ? "checkbox-circle" : props.tone === "info" ? "information" : "circle"}
          class={`mt-0.5 size-3.5 shrink-0 ${props.tone === "ready" ? "text-status-success" : props.tone === "info" ? "text-status-info" : "text-muted-foreground"}`}
        />
      )}
      <Text class="shrink text-foreground">{props.label}</Text>
    </View>
  );
}

function CleanUpConfirm(props: {
  disk: SpaceDisk | null; mobile: boolean; size: (bytes: number) => string;
  cancel: () => void; confirm: () => void; testID?: string;
}) {
  const title = () => t("settings.openchamber.spaces.places.cleanUp.confirmTitle");
  const lines = () => {
    const disk = props.disk;
    if (!disk) return [];
    const frees = t("settings.openchamber.spaces.places.cleanUp.frees", { size: props.size(disk.freeBytes) });
    return disk.freesImage ? [frees, t("settings.openchamber.spaces.places.cleanUp.imageAgain")] : [frees];
  };
  const buttons = () => (
    <View class="w-full flex-row justify-end gap-2">
      <Button testID={part(props.testID, "cancel")} variant="outline" size="sm" onPress={props.cancel} label={t("settings.openchamber.spaces.places.cleanUp.cancel")} />
      <Button testID={part(props.testID, "confirm")} size="sm" onPress={props.confirm} label={t("settings.openchamber.spaces.places.cleanUp.confirm")} />
    </View>
  );
  return () => props.mobile ? (
    <MobileOverlayPanel open={props.disk !== null} title={title()} onClose={props.cancel} footer={buttons()} testID={props.testID}>
      <View class="gap-1 px-3 pb-4 pt-1">
        {lines().map((line) => <Text class={`${META} text-muted-foreground`}>{line}</Text>)}
      </View>
    </MobileOverlayPanel>
  ) : (
    <Dialog open={props.disk !== null} onOpenChange={(open) => { if (!open) props.cancel(); }}>
      <DialogContent testID={props.testID} class="max-w-md" accessibilityLabel={title()} accessibilityDescription={lines().join(" ")}>
        <DialogHeader>
          <DialogTitle>{title()}</DialogTitle>
          <View class="gap-1">
            {lines().map((line) => <Text class={`${META} text-muted-foreground`}>{line}</Text>)}
          </View>
        </DialogHeader>
        <DialogFooter>{buttons()}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CleanUpOutcome(props: { outcome: SpaceCleanUp; size: (bytes: number) => string; testID?: string }) {
  return (
    <View testID={props.testID} class="gap-0.5" accessibilityLiveRegion="polite">
      <Text class={`${META} text-muted-foreground`}>{t("settings.openchamber.spaces.places.cleanUp.freed", { size: props.size(props.outcome.freedBytes) })}</Text>
      {props.outcome.kept.some(({ reason }) => reason === "in_use") ? (
        <Text class={`${META} text-muted-foreground`}>{t("settings.openchamber.spaces.places.cleanUp.keptInUse")}</Text>
      ) : null}
      {props.outcome.kept.some(({ reason }) => reason === "failed") ? (
        <Text class={`${META} text-status-warning`}>{t("settings.openchamber.spaces.places.cleanUp.keptFailed")}</Text>
      ) : null}
    </View>
  );
}

type DiskProps = {
  placeId: string; host?: SpacePlacesHost; mobile: boolean;
  describe: (failure: Failure, machine?: string) => string;
  size: (bytes: number) => string;
  testID?: string;
};

function PlaceDisk(props: DiskProps) {
  const disk = readOnChange((abort) => props.host?.readDisk(props.placeId, abort));
  const confirming = signal(false);
  const cleanUp = signal<Mutation<SpaceCleanUp>>({ kind: "idle" });
  const download = signal<Mutation<SpaceDisk>>({ kind: "idle" });
  let settleReads = 0;
  const id = (suffix: string) => part(props.testID, suffix);

  effect(() => {
    const snapshot = disk.state();
    const place = props.placeId;
    const host = props.host;
    if (snapshot.kind !== "read" || !host) return;
    const delay = nextDiskReadDelay(snapshot.value, settleReads);
    if (delay === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      host.readDisk(place, controller.signal).then((value) => {
        if (controller.signal.aborted) return;
        if (value.imagePulling) settleReads = 0;
        else if (value.imageBytes === 0 && delay === IMAGE_SETTLE_REFRESH_MS) settleReads += 1;
        disk.replace(value);
      }, (error: Error) => {
        if (!controller.signal.aborted) disk.fail(error);
      });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });

  const runCleanUp = async () => {
    const host = props.host;
    if (!host || cleanUp().kind === "working") return;
    confirming.set(false);
    cleanUp.set({ kind: "working" });
    try {
      const value = await host.cleanUpDisk(props.placeId);
      disk.replace(value.disk);
      cleanUp.set({ kind: "done", value });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      cleanUp.set({ kind: "failed", error });
    }
  };

  const downloadImage = async () => {
    const host = props.host;
    if (!host || download().kind === "working") return;
    download.set({ kind: "working" });
    if (cleanUp().kind === "done" || cleanUp().kind === "failed") cleanUp.set({ kind: "idle" });
    settleReads = 0;
    try {
      disk.replace(await host.pullImage(props.placeId));
      download.set({ kind: "idle" });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      download.set({ kind: "failed", error });
    }
  };

  return () => {
    const read = disk.state();
    if (read.kind === "reading") return <StatusLine testID={id("reading")} tone="busy" label={t("settings.openchamber.spaces.places.disk.reading")} />;
    if (read.kind === "failed") {
      return <Text testID={id("read-error")} class={`${META} text-status-error`}>{t("settings.openchamber.spaces.places.disk.readFailed", { reason: props.describe(read.error) })}</Text>;
    }
    const value = read.value;
    const cleanupState = cleanUp();
    const downloadState = download();
    const imageFailure = downloadState.kind === "failed" ? downloadState.error : value.imageFailure;
    const downloading = value.imagePulling || downloadState.kind === "working";
    const total = (value.imageBytes ?? 0) + value.toolsBytes + value.spacesBytes;
    return (
      <View class="gap-2" testID={props.testID}>
        {downloading ? (
          <StatusLine testID={id("pulling")} tone="busy" label={t("settings.openchamber.spaces.places.image.downloadingNote")} />
        ) : value.imageBytes === null ? (
          <View class="items-start gap-2">
            <StatusLine testID={id("missing")} tone="todo" label={t("settings.openchamber.spaces.places.image.missing")} />
            <Button testID={id("download")} size="sm" variant="outline" onPress={() => void downloadImage()} accessibilityLabel={t("settings.openchamber.spaces.places.image.downloadNow")}>
              <Icon name="download" class="size-3.5" />
              <Text>{t("settings.openchamber.spaces.places.image.downloadNow")}</Text>
            </Button>
          </View>
        ) : (
          <StatusLine testID={id("ready")} tone="ready" label={t("settings.openchamber.spaces.places.image.ready")} />
        )}
        {total > 0 || cleanupState.kind === "working" ? (
          <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
            <Text class={`${META} text-muted-foreground`}>{t("settings.openchamber.spaces.places.disk.total", { size: props.size(total) })}</Text>
            {cleanupState.kind === "working" ? (
              <StatusLine testID={id("cleaning")} tone="busy" label={t("settings.openchamber.spaces.places.cleanUp.running")} />
            ) : value.freeBytes > 0 && !value.imagePulling ? (
              <Button
                testID={id("cleanup")}
                size="xs" variant="outline"
                label={t("settings.openchamber.spaces.places.cleanUp.freeUp", { size: props.size(value.freeBytes) })}
                onPress={() => confirming.set(true)}
              />
            ) : null}
          </View>
        ) : null}
        {imageFailure ? <Text testID={id("image-error")} role="alert" class={`${META} text-status-error`}>{props.describe(imageFailure)}</Text> : null}
        {cleanupState.kind === "done" ? <CleanUpOutcome testID={id("outcome")} outcome={cleanupState.value} size={props.size} /> : null}
        {cleanupState.kind === "failed" ? (
          <Text testID={id("cleanup-error")} role="alert" class={`${META} text-status-error`}>{t("settings.openchamber.spaces.places.cleanUp.failed", { reason: props.describe(cleanupState.error) })}</Text>
        ) : null}
        <CleanUpConfirm
          testID={id("confirm")}
          disk={confirming() ? value : null}
          mobile={props.mobile}
          size={props.size}
          cancel={() => confirming.set(false)}
          confirm={() => void runCleanUp()}
        />
      </View>
    );
  };
}

function MachineField(props: {
  machine: string | null; host?: SpacePlacesHost; onChange: (place: SpacePlace | null) => void;
  describe: (failure: Failure) => string; testID?: string;
}) {
  const draft = signal(props.machine ?? "");
  const edited = signal(false);
  const state = signal<Mutation<never>>({ kind: "idle" });
  const saving = () => state().kind === "working";
  const unchanged = () => draft().trim() === (props.machine ?? "");
  const id = (suffix: string) => part(props.testID, suffix);
  const label = () => t("settings.openchamber.spaces.places.machine.label");
  effect(() => { if (!edited()) draft.set(props.machine ?? ""); });
  const save = async (value: string) => {
    const host = props.host;
    if (!host || saving()) return;
    state.set({ kind: "working" });
    (host.reportSaveState ?? reportSettingsSaveState)("saving");
    try {
      const place = await host.setMachine(value.trim());
      (host.reportSaveState ?? reportSettingsSaveState)("saved");
      state.set({ kind: "idle" });
      props.onChange(place);
      edited.set(false);
    } catch (error) {
      (host.reportSaveState ?? reportSettingsSaveState)("error");
      if (!(error instanceof Error)) throw error;
      state.set({ kind: "failed", error });
    }
  };
  return (
    <View testID={props.testID} class="gap-1">
      <SettingsFieldRow
        settingsItem="general.isolated-spaces-machine"
        label={label()}
        info={t("settings.openchamber.spaces.places.machine.info")}
        alignEnd={false}
        controlClass="flex-wrap"
      >
        <Input
          testID={id("input")}
          value={draft()}
          label={label()}
          onChange={(value) => {
            draft.set(value);
            edited.set(true);
            if (state().kind === "failed") state.set({ kind: "idle" });
          }}
          onSubmit={() => { if (!unchanged()) void save(draft()); }}
          placeholder={t("settings.openchamber.spaces.places.machine.placeholder")}
          class={FIELD}
          inputClass="font-mono"
          disabled={saving()}
        />
        <Button
          testID={id("check")}
          size="sm" variant="outline" disabled={saving() || unchanged()}
          onPress={() => void save(draft())}
          accessibilityLabel={saving() ? t("settings.openchamber.spaces.places.machine.checking") : t("settings.openchamber.spaces.places.machine.check")}
        >
          {saving() ? <Spinner class="size-3.5" /> : null}
          <Text>{saving() ? t("settings.openchamber.spaces.places.machine.checking") : t("settings.openchamber.spaces.places.machine.check")}</Text>
        </Button>
        {props.machine !== null ? <Button testID={id("remove")} size="sm" variant="ghost" class="font-normal" disabled={saving()} onPress={() => void save("")} label={t("settings.openchamber.spaces.places.machine.remove")} /> : null}
      </SettingsFieldRow>
      {() => {
        const status = state();
        return status.kind === "failed" ? <Text testID={id("error")} role="alert" class={`${META} text-status-error`}>{props.describe(status.error)}</Text> : null;
      }}
    </View>
  );
}

function PlaceSpaceRow(props: { entry: SpaceEntry; mobile: boolean; describe: (failure: Failure) => string; testID?: string }) {
  const mark = select(useSpacesStore, (state) => state.spaces.get(props.entry.id));
  const action = select(useSpacesStore, (state) => state.actions.get(props.entry.id));
  const status = (): NonNullable<SpaceRowProps["spaceStatus"]> => {
    const entry = props.entry;
    const current = action();
    const store = useSpacesStore.getState();
    return {
      testID: part(props.testID, "status"),
      entry,
      mark: mark(),
      action: current,
      spaceCondition: spaceConditionOf(entry, mark(), current),
      spaceAccessNotice: spaceAccessNoticeOf(entry),
      providerGrants: new Map(entry.grants.flatMap((grant) => "provider" in grant ? [[grant.provider, providerGrantOf(entry.grants, grant.provider)] as const] : [])),
      spaceFailureText: {
        creation: entry.failure ? props.describe(entry.failure) : undefined,
        action: current?.kind === "failed" ? props.describe(current.failure) : undefined,
        access: entry.accessFailures.map((failure) => props.describe(failure)),
      },
      runSpaceAction: (spaceId, next) => void runSpaceAction(spaceId, next),
      openDeleteDialog: (spaceId) => store.openDeleteDialog(spaceId),
      openAccessDialog: (spaceId, providerId) => store.openAccessDialog(spaceId, providerId),
      openSetupOutputDialog: (spaceId) => store.openSetupOutputDialog(spaceId),
    };
  };
  return (
    <View testID={props.testID}>
      <SpaceRow entry={props.entry} actions={props.mobile ? "sheet" : "menu"} showFolder spaceStatus={status()} />
    </View>
  );
}

function PlaceBlock(props: DiskProps & {
  place: SpacePlace; title: string; field?: JSX.Element; spaces?: readonly SpaceEntry[] | null;
  journeyError?: Error | null; retry: () => void;
}) {
  const id = (suffix: string) => part(props.testID, suffix);
  const row = (entry: SpaceEntry) => (
    <PlaceSpaceRow testID={id(`space-${entry.id}`)} entry={entry} mobile={props.mobile} describe={props.describe} />
  );
  const content = () => {
    const place = props.place;
    const spaces = props.spaces;
    if (!place.available) {
      const setup = Boolean(place.setup?.remedy || place.setup?.job);
      return (
        <>
          {setup ? <DockerSetupNotice place={place} onRecheck={props.retry} withCheck /> : (
            <StatusLine testID={id("unavailable")} tone="info" label={props.describe(place, place.machine ?? undefined)} />
          )}
          {spaces?.length ? (
            <View class="gap-1">
              <Text class={`${META} text-muted-foreground`}>{spaces.length === 1 ? t("settings.openchamber.spaces.places.lastSeenSingle") : t("settings.openchamber.spaces.places.lastSeenPlural", { count: spaces.length })}</Text>
              {spaces.map((entry) => (
                <View testID={id(`space-${entry.id}`)} class="flex-row items-center gap-2 opacity-60">
                  <Icon name="instance" class="size-4 text-muted-foreground" />
                  <Text class="min-w-0 shrink truncate text-[13.5px] leading-5 text-foreground">{entry.name}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {setup ? null : <Button testID={id("retry")} size="sm" variant="outline" class="self-start" onPress={props.retry} label={t("settings.openchamber.spaces.places.retry")} />}
        </>
      );
    }
    const running = spaces?.filter(({ state }) => state === "running").length ?? 0;
    const stopped = spaces?.filter(({ state }) => state === "exited").length ?? 0;
    const gone = spaces?.filter(({ state }) => state === "missing") ?? [];
    const engine = place.setup?.memory?.engine;
    const engineKey = engine === "colima" ? "settings.openchamber.spaces.places.dockerRunningColima"
      : engine === "docker_desktop" ? "settings.openchamber.spaces.places.dockerRunningDesktop" : "settings.openchamber.spaces.places.dockerRunning";
    return (
      <>
        {(place.id === "docker" || place.id === SSH_PLACE) && place.version ? <StatusLine tone="ready" label={t(engineKey, { version: place.version })} /> : null}
        <DockerSetupNotice place={place} onRecheck={props.retry} />
        <PlaceDisk placeId={place.id} host={props.host} mobile={props.mobile} size={props.size} describe={props.describe} testID={id("disk")} />
        {running + stopped > 0 ? (
          <Text class={`${META} text-muted-foreground`}>{t("settings.openchamber.spaces.places.spaceCount", { running, stopped })}</Text>
        ) : props.journeyError ? (
          <Text testID={id("journey-error")} class={`${META} text-status-error`}>{t("spaces.page.loadFailed", { reason: props.describe(props.journeyError) })}</Text>
        ) : null}
        {gone.length ? (
          <View class="gap-1 pt-1">
            <Text class="text-[13.5px] leading-5 text-foreground">{t("settings.openchamber.spaces.places.leftBehind")}</Text>
            {gone.map(row)}
          </View>
        ) : null}
      </>
    );
  };
  return (
    <View testID={props.testID}>
      <SettingsControlGroup title={props.title}>
        <View class="gap-2">
          {props.field}
          {content()}
        </View>
      </SettingsControlGroup>
    </View>
  );
}

export function SpacePlacesSettings(props: SpacePlacesSettingsProps = {}) {
  const mobile = select(useUIStore, (state) => state.isMobile);
  const places = readOnChange((abort) => props.host?.listPlaces(abort));
  const id = (suffix: string) => part(props.testID, suffix);
  const describe = (failure: Failure, machine?: string) => (props.failureText ?? describeFailure)(failure, machine);
  const size = (bytes: number) => (props.diskSize ?? sizeInBytes)(bytes);
  const refresh = () => { void props.host?.refreshJourney().catch(() => {}); };
  const retry = () => {
    places.retry();
    refresh();
  };
  const machineChanged = (place: SpacePlace | null) => {
    const current = places.state();
    if (current.kind !== "read") return;
    const others = current.value.filter((entry) => entry.id !== SSH_PLACE);
    places.replace(place ? [...others, place] : others);
    refresh();
  };
  const content = () => {
    const current = places.state();
    if (current.kind === "reading") return <Text testID={id("reading")} class={`${META} text-muted-foreground`}>{t("settings.openchamber.spaces.places.reading")}</Text>;
    if (current.kind === "failed") {
      return (
        <View class="items-start gap-2">
          <Text testID={id("error")} class={`${META} text-status-error`}>{t("settings.openchamber.spaces.places.readFailed", { reason: describe(current.error) })}</Text>
          <Button testID={id("retry")} size="sm" variant="outline" onPress={retry} label={t("settings.openchamber.spaces.places.retry")} />
        </View>
      );
    }
    const ssh = current.value.find((place) => place.id === SSH_PLACE);
    const field = () => <MachineField machine={ssh?.machine ?? null} host={props.host} describe={describe} onChange={machineChanged} testID={id("machine")} />;
    const spacesAt = (placeId: string) => props.spaces?.filter((entry) => entry.placeId === placeId);
    const leftBehind = ssh ? [] : spacesAt(SSH_PLACE) ?? [];
    return (
      <View class="gap-6">
        {current.value.map((place) => (
          <PlaceBlock
            place={place}
            placeId={place.id}
            title={place.machine ?? (place.id === "docker" ? t("settings.openchamber.spaces.places.docker") : place.id)}
            field={place.id === SSH_PLACE ? field() : undefined}
            spaces={spacesAt(place.id)}
            journeyError={props.journeyError}
            retry={retry}
            host={props.host}
            mobile={mobile()}
            describe={describe}
            size={size}
            testID={id(place.id)}
          />
        ))}
        {ssh ? null : (
          <SettingsControlGroup title={t("settings.openchamber.spaces.places.machine.title")}>
            <View class="gap-2">
              {field()}
              {leftBehind.length ? (
                <View class="gap-1 pt-1">{leftBehind.map((entry) => (
                  <PlaceSpaceRow testID={id(`unassigned-${entry.id}`)} entry={entry} mobile={mobile()} describe={describe} />
                ))}</View>
              ) : null}
            </View>
          </SettingsControlGroup>
        )}
      </View>
    );
  };
  return <View testID={props.testID}>{content()}</View>;
}
