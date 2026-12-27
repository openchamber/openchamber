import { Text, View, computed, effect, signal, untracked } from "nsh";
import type { JSX } from "nsh";

import type { HostLoginOffer, KeySourceChoice, SpaceModelProviderOption } from "@/components/session/spaces/spaceModelKeys";
import { generateBranchSlug } from "@/lib/git/branchNameGenerator";
import type { I18nParams } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { SPACE_LOGIN_ONLY_PROVIDERS } from "@/lib/spaces/model-access";
import { registryDomainsOf } from "@/lib/spaces/registry-domains";
import type { SpaceModelAccess } from "@/lib/spaces/space-creation";
import type { SpaceSetupPlan } from "@/lib/spaces/space-setup";
import type { CreateSpaceRequest, SpaceEntry, SpaceFailure, SpacePlace, SpaceStart } from "@/lib/spaces/spaces-api";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DockerSetupNotice } from "./docker-setup-notice";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ModelKeySource } from "./model-key-source";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsRadioGroup, SettingsRadioOption } from "./settings-section";
import { Spinner } from "./spinner";

type PlacesState = { kind: "checking" } | { kind: "ready"; places: SpacePlace[] } | { kind: "failed"; failure: SpaceFailure };
type ChangesState = { kind: "loading" } | { kind: "ready"; files: string[] } | { kind: "unknown" };
type AccessChoice = KeySourceChoice & { selected: boolean; sourceChosen: boolean };
type LocalEntry = { name: string; isFile: boolean };
type ModelChoice = { providerId: string; modelId: string };

export type NewSpaceStart = {
  projectId: string;
  setup: SpaceSetupPlan;
  request: Omit<CreateSpaceRequest, "setupCommands" | "grants">;
  access: SpaceModelAccess[];
  refusalMessage: string;
};

export type NewSpaceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: { id: string; path: string };
  listSpacePlaces?: (signal?: AbortSignal) => Promise<SpacePlace[]>;
  getGitStatus?: (directory: string, options: { fresh: boolean }) => Promise<{ files: { path: string }[] }>;
  listLocalDirectory?: (path: string) => Promise<LocalEntry[]>;
  hostLogins?: ReadonlyMap<string, HostLoginOffer> | null;
  providers?: SpaceModelProviderOption[];
  usableHostLoginOf?: (logins: ReadonlyMap<string, HostLoginOffer> | null, providerId: string) => HostLoginOffer | null;
  defaultKeySource?: (provider: SpaceModelProviderOption, login: HostLoginOffer | null) => KeySourceChoice["source"];
  isAccessChoiceComplete?: (provider: SpaceModelProviderOption, choice: KeySourceChoice) => boolean;
  modelGrantOf?: (provider: SpaceModelProviderOption, choice: KeySourceChoice) => SpaceModelAccess;
  isDomainName?: (value: string) => boolean;
  failureOfError?: (error: Error) => SpaceFailure;
  spaceFailureText?: (failure: SpaceFailure, params?: I18nParams) => string;
  resolveSpaceSetupPlan?: (projectDirectory: string) => Promise<SpaceSetupPlan>;
  startSpaceCreation?: (start: NewSpaceStart) => Promise<SpaceEntry | void>;
  composerModelForSpaceAccess?: (providers: readonly string[]) => ModelChoice | null;
  testID?: string;
};

const noPlaces = async (): Promise<SpacePlace[]> => [];
const noGitStatus = (): Promise<{ files: { path: string }[] }> => Promise.reject(new Error("git status unavailable"));
const readLocalDirectory = (path: string): Promise<LocalEntry[]> => opencodeClient.listLocalDirectory(path);
const noLogin = (): HostLoginOffer | null => null;
const envSource = (): KeySourceChoice["source"] => "env";
const anyChoice = () => true;
const noDomain = () => false;
const plainFailure = (error: Error): SpaceFailure => ({ code: "unknown", message: error.message });
const failureMessage = (failure: SpaceFailure) => failure.code === "place_missing"
  ? t("spaces.failure.placeMissing")
  : t("spaces.failure.unexpected", { message: failure.message || failure.code });
const noCreation = (): Promise<never> => Promise.reject(new Error("space creation unavailable"));
const noModel = (): ModelChoice | null => null;

const META = "text-[12.5px] leading-[18px]";
const LABEL = "text-[13.5px] leading-[20px]";

export function NewSpaceDialog(props: NewSpaceDialogProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const failureText = (failure: SpaceFailure, params?: I18nParams) => (props.spaceFailureText ?? failureMessage)(failure, params);
  const usableLogin = (providerId: string) => (props.usableHostLoginOf ?? noLogin)(logins(), providerId);
  const logins = () => props.hostLogins ?? null;
  const providers = () => props.providers ?? [];

  const places = signal<PlacesState>({ kind: "checking" });
  const placesTurn = signal(0);
  const recheckPlaces = () => placesTurn.set(untracked(placesTurn) + 1);
  effect(() => {
    if (!props.open) return;
    placesTurn();
    const controller = new AbortController();
    const list = props.listSpacePlaces ?? noPlaces;
    untracked(() => {
      places.set({ kind: "checking" });
      list(controller.signal).then((found) => {
        if (controller.signal.aborted) return;
        if (found.length === 0) places.set({ kind: "failed", failure: { code: "place_missing", message: "" } });
        else places.set({ kind: "ready", places: found });
      }, (error: Error) => {
        if (controller.signal.aborted) return;
        places.set({ kind: "failed", failure: (props.failureOfError ?? plainFailure)(error) });
      });
    });
    return () => controller.abort();
  });

  const changes = signal<ChangesState>({ kind: "loading" });
  effect(() => {
    if (!props.open) return;
    const directory = props.project.path;
    const read = props.getGitStatus ?? noGitStatus;
    let current = true;
    untracked(() => {
      changes.set({ kind: "loading" });
      read(directory, { fresh: true }).then(
        (status) => { if (current) changes.set({ kind: "ready", files: status.files.map((file) => file.path) }); },
        () => { if (current) changes.set({ kind: "unknown" }); },
      );
    });
    return () => { current = false; };
  });

  const name = signal(generateBranchSlug());
  const placeId = signal<string | null>(null);
  const start = signal<SpaceStart | null>(null);
  const showFiles = signal(false);
  const mode = signal<"allowlist" | "open" | null>(null);
  const domains = signal<string[]>([]);
  const domainInput = signal("");
  const domainError = signal(false);
  const access = signal<Record<string, AccessChoice>>({});
  const submitting = signal(false);
  const submitError = signal<string | null>(null);

  effect(() => {
    if (!props.open) return;
    untracked(() => {
      name.set(generateBranchSlug());
      placeId.set(null);
      start.set(null);
      showFiles.set(false);
      mode.set(null);
      domains.set([]);
      domainInput.set("");
      domainError.set(false);
      submitError.set(null);
      access.set({});
    });
  });

  let domainsTouched = false;
  effect(() => {
    if (!props.open) return;
    const path = props.project.path;
    const read = props.listLocalDirectory ?? readLocalDirectory;
    domainsTouched = false;
    let current = true;
    untracked(() => {
      read(path).then((entries) => {
        if (!current || domainsTouched) return;
        domains.set(registryDomainsOf(entries.filter((entry) => entry.isFile).map((entry) => entry.name)));
      }, () => undefined);
    });
    return () => { current = false; };
  });

  effect(() => {
    if (!props.open) return;
    const options = providers();
    logins();
    untracked(() => {
      const currentProviderId = useConfigStore.getState().currentProviderId;
      const current = access();
      let changed = false;
      const next = { ...current };
      for (const provider of options) {
        const existing = current[provider.id];
        const source = provider.custom ? "env" : (props.defaultKeySource ?? envSource)(provider, usableLogin(provider.id));
        if (!existing) {
          next[provider.id] = { selected: provider.id === currentProviderId && !provider.custom?.blocked, source, sourceChosen: Boolean(provider.custom), envName: provider.key?.envName ?? "", value: "" };
          changed = true;
        } else if (!existing.sourceChosen && existing.source !== source) {
          next[provider.id] = { ...existing, source };
          changed = true;
        }
      }
      if (changed) access.set(next);
    });
  });

  const changedFiles = computed(() => {
    const current = changes();
    return current.kind === "ready" ? current.files : [];
  });
  const hasChanges = () => changedFiles().length > 0;
  const effectiveStart = (): SpaceStart => start() ?? (hasChanges() ? "uncommitted" : "clean");
  const listed = computed(() => {
    const current = places();
    return current.kind === "ready" ? current.places : [];
  });
  const place = computed(() => listed().find((candidate) => candidate.id === placeId()) ?? listed().find((candidate) => candidate.available) ?? listed()[0] ?? null);
  const canRestrict = () => {
    const current = place();
    return current === null || !current.available || current.hostIsolation;
  };
  const effectiveMode = () => (mode() === "allowlist" && !canRestrict() ? "open" : mode() ?? (canRestrict() ? "allowlist" : "open"));
  const chosenAccess = computed(() => providers().filter((provider) => access()[provider.id]?.selected));
  const accessIncomplete = () => chosenAccess().some((provider) => !(props.isAccessChoiceComplete ?? anyChoice)(provider, access()[provider.id]));
  const canCreate = () => place()?.available === true && name().trim() !== "" && changes().kind !== "loading" && !accessIncomplete() && !submitting();

  const addDomain = () => {
    const isDomain = props.isDomainName ?? noDomain;
    const candidates = untracked(domainInput).split(/[\s,]+/).map((value) => value.trim().toLowerCase()).filter(Boolean);
    if (candidates.length === 0) return;
    const invalid = candidates.filter((value) => !isDomain(value));
    domainsTouched = true;
    domains.set(Array.from(new Set([...untracked(domains), ...candidates.filter((value) => isDomain(value))])));
    domainInput.set(invalid.join(" "));
    domainError.set(invalid.length > 0);
  };

  const updateAccess = (providerId: string, change: Partial<AccessChoice>) => {
    const current = untracked(access);
    access.set({ ...current, [providerId]: { ...current[providerId], ...change } });
  };

  const handleCreate = async () => {
    const chosenPlace = untracked(place);
    if (!untracked(canCreate) || chosenPlace === null) return;
    submitting.set(true);
    submitError.set(null);
    const grantOf = props.modelGrantOf;
    const choices = untracked(access);
    const grants: SpaceModelAccess[] = grantOf ? untracked(chosenAccess).map((provider) => grantOf(provider, choices[provider.id])) : [];
    const networkMode = untracked(effectiveMode);
    const project = props.project;
    const request = {
      projectDirectory: project.path,
      placeId: chosenPlace.id,
      name: untracked(name).trim(),
      start: untracked(effectiveStart),
      network: { mode: networkMode, domains: networkMode === "allowlist" ? untracked(domains) : [] },
    };
    try {
      const setup = await (props.resolveSpaceSetupPlan ?? noCreation)(project.path);
      await (props.startSpaceCreation ?? noCreation)({
        projectId: project.id,
        setup,
        request,
        access: grants,
        refusalMessage: t("spaces.create.queueRefused"),
      });
      const model = (props.composerModelForSpaceAccess ?? noModel)(grants.map((grant) => grant.provider));
      if (model) {
        useConfigStore.getState().setProvider(model.providerId);
        useConfigStore.getState().setModel(model.modelId);
      }
      props.onOpenChange(false);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      submitError.set(failureText((props.failureOfError ?? plainFailure)(error)));
    } finally {
      submitting.set(false);
    }
  };

  const block = (key: string, title: string, children: JSX.Element, info?: string) => (
    <View testID={id(`${key}-block`)} class="min-w-0 flex-col gap-2">
      <View class="flex-row items-center gap-1.5">
        <Text testID={id(`${key}-label`)} class={`${META} font-semibold text-foreground`}>{title}</Text>
        {info ? <SettingsInfoHint testID={id(`${key}-info`)}>{info}</SettingsInfoHint> : null}
      </View>
      {children}
    </View>
  );

  const placeName = (candidate: SpacePlace) => candidate.machine ?? t("spaces.create.place.localDocker");
  const placeDetails = (candidate: SpacePlace) => {
    const setupShown = candidate.setup && (candidate.setup.remedy || candidate.setup.job || (candidate.available && candidate.setup.memory?.low));
    return (
      <>
        {setupShown ? <DockerSetupNotice place={candidate} onRecheck={recheckPlaces} withCheck={!candidate.available} /> : null}
        {!setupShown && !candidate.available ? (
          <Text testID={id("place-error")} class={`${META} text-status-error`}>
            {failureText(candidate, candidate.machine === null ? undefined : { machine: candidate.machine })}
          </Text>
        ) : null}
        {candidate.machine !== null ? (
          <Text testID={id("place-keys")} class={`${META} text-status-warning`}>{t("spaces.create.place.keysOnMachine", { machine: candidate.machine })}</Text>
        ) : null}
      </>
    );
  };

  const placeBlock = () => {
    const current = places();
    if (current.kind === "checking") {
      return (
        <View testID={id("place-checking")} accessibilityLiveRegion="polite" class="flex-row items-center gap-1.5">
          <Spinner class="h-3.5 w-3.5" />
          <Text class={`${META} text-muted-foreground`}>{t("spaces.create.place.checking")}</Text>
        </View>
      );
    }
    if (current.kind === "failed") {
      return <Text testID={id("place-failed")} class={`${META} text-status-error`}>{failureText(current.failure)}</Text>;
    }
    const chosen = place();
    if (listed().length === 1 && chosen !== null) {
      return (
        <View class="gap-2">
          <View testID={id("place-single")} class={`flex-row items-start gap-2 ${LABEL} text-foreground`}>
            <Icon name="server" class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <View class="min-w-0 flex-1 flex-row flex-wrap items-baseline">
              <Text>{placeName(chosen)}</Text>
              {chosen.available && chosen.version ? <Text class={`ms-2 whitespace-nowrap ${META} text-muted-foreground`}>{`Docker ${chosen.version}`}</Text> : null}
            </View>
          </View>
          {placeDetails(chosen)}
        </View>
      );
    }
    return (
      <View class="gap-2">
        <SettingsRadioGroup testID={id("place-options")} accessibilityLabel={t("spaces.create.place.label")}>
          {listed().map((candidate, index) => (
            <SettingsRadioOption
              testID={id(`place-${index}`)}
              ariaLabel={placeName(candidate)}
              selected={place()?.id === candidate.id}
              onSelect={() => placeId.set(candidate.id)}
              label={placeName(candidate)}
            />
          ))}
        </SettingsRadioGroup>
        {chosen ? placeDetails(chosen) : null}
      </View>
    );
  };

  const filesText = () => (changedFiles().length === 1 ? t("spaces.create.start.filesSingle") : t("spaces.create.start.filesPlural", { count: changedFiles().length }));
  const startDescription = () => {
    const current = changes();
    if (current.kind === "loading") return t("spaces.create.start.changesChecking");
    if (current.kind === "unknown") return t("spaces.create.start.changesUnknown");
    return hasChanges() ? filesText() : undefined;
  };
  const codeBlock = () => (changes().kind === "ready" && !hasChanges() ? (
    <Text testID={id("start-clean-only")} class={`${META} text-muted-foreground`}>{t("spaces.create.start.cleanOnly")}</Text>
  ) : (
    <View class="gap-1.5">
      <SettingsRadioGroup testID={id("start-options")} accessibilityLabel={t("spaces.create.start.label")}>
        <SettingsRadioOption
          testID={id("start-clean")}
          ariaLabel={t("spaces.create.start.clean")}
          selected={effectiveStart() === "clean"}
          onSelect={() => start.set("clean")}
          label={t("spaces.create.start.clean")}
        />
        <SettingsRadioOption
          testID={id("start-uncommitted")}
          ariaLabel={t("spaces.create.start.uncommitted")}
          selected={effectiveStart() === "uncommitted"}
          onSelect={() => start.set("uncommitted")}
          disabled={changes().kind !== "ready"}
          label={t("spaces.create.start.uncommitted")}
          description={startDescription()}
        />
      </SettingsRadioGroup>
      {hasChanges() && effectiveStart() === "uncommitted" ? (
        <View class="ps-6">
          <View
            testID={id("files-toggle")}
            role="button"
            class={`mt-[0.3125rem] mb-px flex-row items-center self-start ${META} text-muted-foreground hover:text-foreground`}
            onPress={() => showFiles.set(!untracked(showFiles))}
          >
            <Text>{showFiles() ? t("spaces.create.start.hideFiles") : t("spaces.create.start.showFiles")}</Text>
            <Icon name={showFiles() ? "arrow-down-s" : "arrow-right-s"} class="ms-0.5 h-3.5 w-3.5" />
          </View>
          {showFiles() ? (
            <ScrollableOverlay testID={id("files")} outerClass="mt-1 max-h-32" class={`${META} text-muted-foreground`} disableHorizontal>
              <View style={{ direction: "ltr" }}>
                {changedFiles().map((file, index) => <Text testID={id(`file-${index}`)} class="truncate font-mono">{file}</Text>)}
              </View>
            </ScrollableOverlay>
          ) : null}
        </View>
      ) : null}
    </View>
  ));

  const networkBlock = () => (
    <View class="gap-1.5">
      <SettingsRadioGroup testID={id("network-options")} accessibilityLabel={t("spaces.create.network.label")}>
        <SettingsRadioOption
          testID={id("network-allowlist")}
          ariaLabel={t("spaces.create.network.allowlist")}
          selected={effectiveMode() === "allowlist"}
          onSelect={() => mode.set("allowlist")}
          disabled={!canRestrict()}
          label={t("spaces.create.network.allowlist")}
          description={canRestrict() ? undefined : t("spaces.create.network.cannotRestrict")}
        />
        <View class="gap-1.5 ps-6">
          <If when={domains().length > 0}>
            <View testID={id("domains")} class="flex-row flex-wrap gap-1">
              <Each of={domains()} key={(domain) => domain}>{(domain, index) => (
                <View testID={id(`domain-${index()}`)} class={`flex-row items-center gap-1 rounded-md bg-surface-muted px-1.5 py-0.5 ${META} text-foreground`}>
                  <Text class="font-mono" style={{ direction: "ltr" }}>{domain()}</Text>
                  <View
                    testID={id(`domain-${index()}-remove`)}
                    role="button"
                    accessibilityLabel={t("spaces.create.network.removeDomain", { domain: domain() })}
                    accessibilityState={{ disabled: effectiveMode() !== "allowlist" }}
                    disabled={effectiveMode() !== "allowlist"}
                    onPress={() => {
                      domainsTouched = true;
                      const removed = untracked(domain);
                      domains.set(untracked(domains).filter((value) => value !== removed));
                    }}
                  >
                    <Icon name="close" class="h-3 w-3 text-muted-foreground hover:text-foreground" />
                  </View>
                </View>
              )}</Each>
            </View>
          </If>
          <Input
            testID={id("domain-input")}
            value={domainInput()}
            onChange={(value) => {
              domainInput.set(value);
              if (value.endsWith(",")) {
                queueMicrotask(addDomain);
                return;
              }
              domainError.set(false);
            }}
            onSubmit={() => addDomain()}
            onBlur={addDomain}
            placeholder={t("spaces.create.network.domainPlaceholder")}
            label={t("spaces.create.network.domainPlaceholder")}
            disabled={effectiveMode() !== "allowlist"}
          />
          {domainError() ? <Text testID={id("domain-error")} class={`${META} text-status-error`}>{t("spaces.create.network.domainInvalid")}</Text> : null}
        </View>
        <SettingsRadioOption
          testID={id("network-open")}
          ariaLabel={t("spaces.create.network.open")}
          selected={effectiveMode() === "open"}
          onSelect={() => mode.set("open")}
          label={t("spaces.create.network.open")}
          description={<Text class={cx(effectiveMode() === "open" && "text-status-warning")}>{t("spaces.create.network.openWarning")}</Text>}
        />
      </SettingsRadioGroup>
    </View>
  );

  const modelsBlock = () => (providers().length === 0 ? (
    <Text testID={id("models-none")} class={`${META} text-muted-foreground`}>{t("spaces.create.access.noneAvailable")}</Text>
  ) : (
    <View class="gap-2.5">
      {providers().map((provider, index) => {
        const choice = access()[provider.id];
        if (!choice) return null;
        return (
          <View testID={id(`provider-${index}`)} class="gap-1.5">
            <View
              class={`flex-row items-center gap-2 ${provider.custom?.blocked ? "cursor-not-allowed" : "cursor-pointer"}`}
              onPress={provider.custom?.blocked ? undefined : () => updateAccess(provider.id, { selected: !untracked(access)[provider.id]?.selected })}
            >
              <Checkbox
                testID={id(`provider-${index}-check`)}
                checked={choice.selected}
                onChange={(selected) => updateAccess(provider.id, { selected })}
                ariaLabel={provider.name}
                disabled={Boolean(provider.custom?.blocked)}
              />
              <Text class={`${LABEL} text-foreground`}>{provider.name}</Text>
            </View>
            {choice.selected || provider.custom?.blocked ? (
              <View class="ps-6">
                <ModelKeySource
                  provider={provider}
                  login={usableLogin(provider.id)}
                  choice={choice}
                  onChange={(change: Partial<KeySourceChoice>) => updateAccess(provider.id, { ...change, sourceChosen: true })}
                  machine={place()?.machine ?? null}
                />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  ));

  const nameField = () => (
    <Input testID={id("name")} value={name()} onChange={(value) => name.set(value)} label={t("spaces.create.name.label")} />
  );
  const leftBlocks = () => (
    <>
      {block("name", t("spaces.create.name.label"), nameField())}
      {block("place", t("spaces.create.place.label"), placeBlock())}
      {block("start", t("spaces.create.start.label"), codeBlock(), t("spaces.create.start.ignoredNeverTravel"))}
    </>
  );
  const rightBlocks = () => (
    <>
      {block("network", t("spaces.create.network.label"), networkBlock(), t("spaces.create.network.info"))}
      {block("models", t("spaces.create.access.label"), modelsBlock(), providers().length > 0 ? t("spaces.create.access.info") : undefined)}
    </>
  );
  const body = () => (isMobile() ? (
    <View testID={id("body")} class="min-w-0 flex-col gap-5">
      <Text class={`${META} text-muted-foreground`}>{t("spaces.create.description")}</Text>
      {leftBlocks()}
      {rightBlocks()}
    </View>
  ) : (
    <View testID={id("body")} class="flex-row gap-10">
      <View class="min-w-0 flex-1 flex-col gap-5">{leftBlocks()}</View>
      <View class="min-w-0 flex-1 flex-col gap-5">{rightBlocks()}</View>
    </View>
  ));

  const status = () => {
    const error = submitError();
    if (error) return { text: error, class: "text-status-error", icon: true };
    if (chosenAccess().length === 0 && providers().length > 0) return { text: t("spaces.create.access.noneChosenWarning"), class: "text-muted-foreground", icon: false };
    return null;
  };
  const footer = () => (
    <View class={cx("w-full gap-2", isMobile() ? "flex-col" : "flex-row items-center")}>
      <View
        testID={id("status")}
        accessibilityLiveRegion="polite"
        class={cx("min-h-4 min-w-0 flex-row items-center gap-1.5 text-[12px] leading-[17px]", status()?.class, isMobile() ? "order-first w-full" : "flex-1")}
      >
        {status()?.icon ? <Icon name="error-warning" class="h-3.5 w-3.5 shrink-0" /> : null}
        <Text class={cx(!isMobile() && "truncate")}>{status()?.text ?? ""}</Text>
      </View>
      <View class={cx("shrink-0 flex-row gap-2", isMobile() && "w-full")}>
        <Button
          testID={id("cancel")}
          variant="outline"
          size="sm"
          onPress={() => props.onOpenChange(false)}
          disabled={submitting()}
          class={cx(isMobile() && "flex-1")}
          label={t("spaces.create.cancel")}
        />
        <Button
          testID={id("submit")}
          size="sm"
          onPress={() => void handleCreate()}
          disabled={!canCreate()}
          class={cx("gap-1.5", isMobile() && "flex-1")}
        >
          {submitting() ? <Icon name="loader-4" class="size-4 animate-spin" /> : null}
          <Text>{t("spaces.create.submit")}</Text>
        </Button>
      </View>
    </View>
  );

  return (
    <If
      when={isMobile()}
      else={(
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
          <DialogContent ownScroll testID={id("popup")} class="h-[480px] max-w-3xl flex-col">
            <DialogHeader testID={id("header")}>
              <DialogTitle testID={id("title")} icon="instance">{t("spaces.create.title")}</DialogTitle>
              <DialogDescription testID={id("description")}>{t("spaces.create.description")}</DialogDescription>
            </DialogHeader>
            <ScrollableOverlay testID={id("scroll")} outerClass="mt-2 min-h-0 flex-1" disableHorizontal>
              <View class="pe-3">{body()}</View>
            </ScrollableOverlay>
            <DialogFooter testID={id("footer")} class="mt-1">{footer()}</DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    >
      <MobileOverlayPanel testID={id("popup")} open={props.open} title={t("spaces.create.title")} onClose={() => props.onOpenChange(false)} footer={footer()}>
        <View class="px-3 pb-4 pt-1">{body()}</View>
      </MobileOverlayPanel>
    </If>
  );
}
