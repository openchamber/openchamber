import { effect, signal, Text, untracked, View } from "nsh";

import type { GitIdentityProfile } from "@/lib/api/git-identity";
import { identityTransport } from "@/lib/api/git-identity";
import type { SkillsRepoScanRequest, SkillsRepoScanResponse } from "@/lib/api/skills-catalog";
import type { SkillCatalogConfig } from "@/lib/settings/parsers";
import { GLOBAL_IDENTITY_ID } from "@/lib/source-control/identity";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ProviderIcon } from "./provider-icon";
import { Select } from "./select";
import type { SelectOption } from "./select";
import { SettingsInfoHint } from "./settings-info-hint";
import { toast } from "./toast";

export type CatalogIdentity = {
  id: string;
  name: string;
  transport?: GitIdentityProfile["transport"];
  account?: { provider?: string } | null;
};

export type AddCatalogDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  catalogId?: string | null;
  readCatalogs?: () => Promise<SkillCatalogConfig[] | null>;
  writeCatalogs?: (catalogs: SkillCatalogConfig[]) => Promise<{ ok: boolean }>;
  loadIdentities?: () => void;
  readRemoteIdentities?: () => Promise<readonly CatalogIdentity[]>;
  identities?: readonly CatalogIdentity[];
  knownIdentities?: readonly CatalogIdentity[];
  remote?: boolean;
  isVSCodeRuntime?: boolean;
  descriptorOf?: (provider: string | undefined) => SourceControlProviderDescriptor;
  scanRepo?: (request: SkillsRepoScanRequest) => Promise<SkillsRepoScanResponse>;
  isScanning?: boolean;
  onSaved?: (catalogId: string) => Promise<void> | void;
  testID?: string;
};

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
const NONE = "none";

const generateCatalogId = () => `custom:${Date.now()}-${Math.random().toString(16).slice(2)}`;

const guessLabelFromSource = (value: string) => {
  const trimmed = value.trim();
  if (trimmed.startsWith("git@")) return `${trimmed.split(":")[1] ?? ""}`.replace(/\.git$/i, "");
  if (trimmed.startsWith("https://")) return trimmed.split("/").slice(3).filter(Boolean).join("/").replace(/\.git$/i, "");
  const shorthand = trimmed.match(/^([^/\s]+)\/([^/\s]+)(?:\/.+)?$/);
  if (shorthand) return `${shorthand[1]}/${(shorthand[2] ?? "").replace(/\.git$/i, "")}`;
  return trimmed;
};

const noScan = async (): Promise<SkillsRepoScanResponse> => ({ ok: false });
const noCatalogs = async (): Promise<SkillCatalogConfig[] | null> => null;
const noWrite = async () => ({ ok: false });

export function AddCatalogDialog(props: AddCatalogDialogProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const label = signal("");
  const source = signal("");
  const subpath = signal("");
  const existingCatalogs = signal<SkillCatalogConfig[] | null>(null);
  const scanCount = signal<number | null>(null);
  const scanOk = signal(false);
  const gitIdentityId = signal<string | null>(null);
  const remoteIdentities = signal<readonly CatalogIdentity[]>([]);
  let scanRequestId = 0;
  let loadRequestId = 0;

  const invalidateScan = () => {
    scanRequestId += 1;
    scanOk.set(false);
    scanCount.set(null);
  };

  effect(() => {
    if (!props.open) return undefined;
    const catalogId = props.catalogId ?? null;
    const requestId = ++loadRequestId;
    scanRequestId += 1;
    label.set("");
    source.set("");
    subpath.set("");
    scanCount.set(null);
    scanOk.set(false);
    gitIdentityId.set(null);
    existingCatalogs.set(null);
    if (props.remote) {
      remoteIdentities.set([]);
      void props.readRemoteIdentities?.().then((identities) => {
        if (loadRequestId === requestId) remoteIdentities.set(identities);
      }, () => {
        if (loadRequestId === requestId) toast.error(t("common.unavailable"));
      });
    } else {
      untracked(() => props.loadIdentities?.());
    }
    void (props.readCatalogs ?? noCatalogs)().then((catalogs) => {
      if (loadRequestId !== requestId) return;
      existingCatalogs.set(catalogs);
      if (!catalogs || !catalogId) return;
      const catalog = catalogs.find((entry) => entry.id === catalogId);
      if (!catalog) return;
      label.set(catalog.label);
      source.set(catalog.source);
      subpath.set(catalog.subpath ?? "");
      gitIdentityId.set(catalog.gitIdentityId ?? null);
      scanOk.set(false);
    });
    return () => {
      loadRequestId += 1;
      scanRequestId += 1;
    };
  });

  const available = () => props.remote ? remoteIdentities() : props.identities ?? [];
  const known = () => props.remote ? remoteIdentities() : props.knownIdentities ?? available();
  const selectedValue = () => {
    const id = gitIdentityId();
    if (!id || id === GLOBAL_IDENTITY_ID) return NONE;
    if (!props.remote && known().some((identity) => identity.id === id && identityTransport(identity) === "system")) return NONE;
    return id;
  };
  const selectedIdentity = () => known().find((identity) => identity.id === selectedValue());
  const showIdentityPicker = () => (available().length > 0 || selectedValue() !== NONE) && !props.isVSCodeRuntime;

  const isDuplicate = () => {
    const normalizedSource = source().trim();
    return (existingCatalogs() ?? []).some((catalog) => (
      catalog.id !== (props.catalogId ?? null)
      && catalog.source.trim() === normalizedSource
      && (catalog.subpath ?? "") === subpath()
    ));
  };

  const unchangedSaved = () => {
    const catalogId = props.catalogId;
    return Boolean(catalogId) && (existingCatalogs() ?? []).some((catalog) => catalog.id === catalogId
      && catalog.source === source().trim()
      && (catalog.subpath ?? "") === subpath()
      && (catalog.gitIdentityId ?? null) === gitIdentityId());
  };

  const addDisabled = () => isDuplicate() || existingCatalogs() === null || !label().trim() || !source().trim()
    || (!unchangedSaved() && !scanOk());

  const handleScan = async () => {
    const trimmedSource = source().trim();
    if (!trimmedSource) {
      toast.error(t("settings.skills.catalog.add.toast.repositoryRequired"));
      return;
    }
    if (!label().trim()) label.set(guessLabelFromSource(trimmedSource));
    scanOk.set(false);
    scanCount.set(null);
    const requestId = scanRequestId + 1;
    scanRequestId = requestId;
    const identity = gitIdentityId();
    const result = await (props.scanRepo ?? noScan)({
      source: trimmedSource,
      subpath: subpath() || undefined,
      gitIdentityId: identity || undefined,
    });
    if (scanRequestId !== requestId) return;
    if (!result.ok) {
      if (result.error?.kind === "authRequired") {
        if (props.isVSCodeRuntime) {
          toast.error(t("settings.skills.catalog.shared.toast.privateRepoNotSupportedVsCode"));
          return;
        }
        if (!showIdentityPicker()) {
          toast.error(t("settings.skills.catalog.add.toast.privateRepoNoIdentity"), {
            action: props.remote ? undefined : {
              label: t("settings.skills.catalog.add.toast.setUpIdentity"),
              onClick: () => {
                props.onOpenChange(false);
                useUIStore.getState().openSettingsAt("git", "git.identities");
              },
            },
          });
          return;
        }
        toast.error(t("settings.skills.catalog.add.toast.authenticationRequiredScan"));
        return;
      }
      toast.error(result.error?.message || t("settings.skills.catalog.add.toast.scanFailed"));
      return;
    }
    const count = result.items?.length || 0;
    scanCount.set(count);
    if (count === 0) {
      toast.error(t("settings.skills.catalog.add.toast.noSkillsFound"));
      scanOk.set(false);
      return;
    }
    scanOk.set(true);
    toast.success(t("settings.skills.catalog.shared.toast.foundSkills", { count }));
  };

  const handleAdd = async () => {
    const trimmedLabel = label().trim();
    const trimmedSource = source().trim();
    const catalogId = props.catalogId ?? null;
    const catalogs = existingCatalogs();
    if (!trimmedLabel) {
      toast.error(t("settings.skills.catalog.add.toast.catalogNameRequired"));
      return;
    }
    if (!trimmedSource) {
      toast.error(t("settings.skills.catalog.add.toast.repositoryRequired"));
      return;
    }
    const original = catalogs?.find((catalog) => catalog.id === catalogId);
    const sourceChanged = !catalogId || !original || original.source !== trimmedSource
      || (original.subpath ?? "") !== subpath() || (original.gitIdentityId ?? null) !== gitIdentityId();
    if (sourceChanged && !scanOk()) {
      toast.error(t("settings.skills.catalog.add.toast.scanBeforeAdd"));
      return;
    }
    if (isDuplicate()) {
      toast.error(t("settings.skills.catalog.add.toast.catalogAlreadyExists"));
      return;
    }
    const next: SkillCatalogConfig = { id: catalogId ?? generateCatalogId(), label: trimmedLabel, source: trimmedSource };
    if (subpath()) next.subpath = subpath();
    const identity = gitIdentityId();
    if (identity) next.gitIdentityId = identity;
    if (catalogs === null || (catalogId && !original)) {
      toast.error(t("settings.skills.catalog.add.toast.saveFailed"));
      return;
    }
    const updated = catalogId ? catalogs.map((catalog) => (catalog.id === catalogId ? next : catalog)) : [...catalogs, next];
    try {
      const saved = await (props.writeCatalogs ?? noWrite)(updated);
      if (!saved.ok) throw new Error(t("settings.skills.catalog.add.toast.saveFailed"));
      existingCatalogs.set(updated);
      await props.onSaved?.(next.id);
      props.onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.skills.catalog.add.toast.saveFailed"));
    }
  };

  const identityOptions = (): SelectOption[] => {
    const selected = selectedValue();
    const options: SelectOption[] = [{ value: NONE, title: t("settings.skills.catalog.shared.auth.default") }];
    if (selected !== NONE && !available().some((identity) => identity.id === selected)) {
      options.push({ value: selected, title: selectedIdentity()?.name ?? selected, disabled: true });
    }
    for (const identity of available()) options.push({ value: identity.id, title: identity.name });
    return options;
  };
  const identityOf = (value: string) => available().find((identity) => identity.id === value);
  const descriptorOf = (provider: string | undefined) => (props.descriptorOf ?? ((id) => unknownProviderDescriptor(id ?? "")))(provider);

  const renderIdentityOption = (option: SelectOption) => {
    if (option.value === NONE) {
      return (
        <View class="min-w-0 flex-1 flex-row items-center gap-2">
          <Icon name="terminal-box" class="size-4" />
          <View class="min-w-0 flex-1 flex-col">
            <Text class={LABEL}>{t("settings.skills.catalog.shared.auth.default")}</Text>
            <Text class={META}>{t("settings.skills.catalog.shared.auth.defaultHint")}</Text>
          </View>
        </View>
      );
    }
    const identity = identityOf(option.value);
    if (!identity) return <Text class="shrink">{option.title}</Text>;
    return (
      <View class="min-w-0 flex-1 flex-row items-center gap-2">
        {identity.transport === "ssh"
          ? <Icon name="key" class="size-4" />
          : <ProviderIcon descriptor={descriptorOf(identity.account?.provider)} className="size-4" />}
        <View class="min-w-0 flex-1 flex-col">
          <Text class={LABEL}>{identity.name}</Text>
          <Text class={META}>
            {identity.transport === "ssh" ? t("settings.skills.catalog.shared.auth.sshHint") : t("settings.skills.catalog.shared.auth.accountHint")}
          </Text>
        </View>
      </View>
    );
  };

  const description = () => [
    t("settings.skills.catalog.add.descriptionPrefix"),
    " SKILL.md",
    t("settings.skills.catalog.add.descriptionSuffix"),
  ].join("");

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent testID={props.testID} class="max-w-xl">
        <DialogHeader>
          <DialogTitle testID={part("title")}>
            {props.catalogId ? t("settings.skills.catalog.edit.title") : t("settings.skills.catalog.add.title")}
          </DialogTitle>
          <DialogDescription testID={part("description")}>{description()}</DialogDescription>
        </DialogHeader>

        <View class="gap-4">
          <View class="gap-2">
            <Text class={LABEL}>{t("settings.skills.catalog.add.field.catalogName")}</Text>
            <Input
              testID={part("name")}
              value={label()}
              onChange={(value) => label.set(value)}
              label={t("settings.skills.catalog.add.field.catalogName")}
              placeholder={t("settings.skills.catalog.add.field.catalogNamePlaceholder")}
            />
          </View>

          <View class="gap-2">
            <View class="flex-row items-center gap-1">
              <Text class={LABEL}>{t("settings.skills.catalog.add.field.repository")}</Text>
              <SettingsInfoHint>{t("settings.skills.catalog.add.field.repositoryHint")}</SettingsInfoHint>
            </View>
            <Input
              testID={part("source")}
              value={source()}
              onChange={(value) => {
                source.set(value);
                invalidateScan();
              }}
              label={t("settings.skills.catalog.add.field.repository")}
              placeholder={t("settings.skills.catalog.shared.field.repositoryPlaceholder")}
            />
          </View>

          <View class="gap-2">
            <Text class={LABEL}>{t("settings.skills.catalog.add.field.optionalSubpath")}</Text>
            <Input
              testID={part("subpath")}
              value={subpath()}
              onChange={(value) => {
                subpath.set(value);
                invalidateScan();
              }}
              label={t("settings.skills.catalog.add.field.optionalSubpath")}
              placeholder={t("settings.skills.catalog.shared.field.subpathPlaceholder")}
            />
          </View>

          {showIdentityPicker() ? (
            <View class="gap-2">
              <View class="flex-row items-center gap-1">
                <Text class={LABEL}>{t("settings.skills.catalog.shared.auth.description")}</Text>
                <SettingsInfoHint>{t("settings.skills.catalog.shared.auth.identitiesHint")}</SettingsInfoHint>
              </View>
              <View class="flex-row">
                <Select
                  testID={part("identity")}
                  portalToBody
                  label={t("settings.skills.catalog.shared.auth.description")}
                  options={identityOptions()}
                  value={selectedValue()}
                  onValueChange={(value) => {
                    gitIdentityId.set(value === NONE ? null : value);
                    invalidateScan();
                  }}
                  align="start"
                  fitMaxWidth={320}
                  renderOption={renderIdentityOption}
                />
              </View>
            </View>
          ) : null}

          {scanCount() !== null ? (
            <Text testID={part("scan-result")} class={META}>
              {t("settings.skills.catalog.add.scanResult", { count: scanCount() ?? 0 })}
            </Text>
          ) : null}

          {isDuplicate() ? (
            <Text testID={part("duplicate")} class={META}>{t("settings.skills.catalog.add.duplicateMessage")}</Text>
          ) : null}
        </View>

        <DialogFooter>
          <Button testID={part("cancel")} size="sm" variant="ghost" onPress={() => props.onOpenChange(false)} label={t("settings.common.actions.cancel")} />
          <Button
            testID={part("scan")}
            size="sm"
            variant="ghost"
            class="gap-2"
            onPress={() => void handleScan()}
            disabled={props.isScanning === true || !source().trim()}
          >
            <Icon name="git-repository" class="h-4 w-4" />
            <Text>{props.isScanning ? t("settings.skills.catalog.shared.actions.scanning") : t("settings.skills.catalog.shared.actions.scan")}</Text>
          </Button>
          <Button
            testID={part("add")}
            size="sm"
            onPress={() => void handleAdd()}
            disabled={addDisabled()}
            label={props.catalogId ? t("settings.skills.catalog.edit.actions.save") : t("settings.skills.catalog.add.actions.addCatalog")}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
