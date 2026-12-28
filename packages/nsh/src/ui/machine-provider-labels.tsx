import { cleanup, signal, Text, untracked, View } from "nsh";

import { runtimeFetch } from "@/lib/runtime-fetch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Input } from "./input/input";
import { MachineModelFields } from "./machine-model-fields";
import { MachineProviderEndpoint } from "./machine-provider-endpoint";
import { changedModelFields, machineProviderLabelsSchema } from "./machine-provider-labels.fields";
import type { Fields, MachineProviderLabelsDraft } from "./machine-provider-labels.fields";
import { SETTINGS_FIELD_LABEL_CLASS, SettingsSection, SettingsStackedField } from "./settings-section";

export type RuntimeFetchInit = {
  directory: string;
  signal: AbortSignal;
  method?: "POST";
  headers?: Record<string, string>;
  body?: string;
  cache?: "no-store";
};

export type MachineProviderLabelsProps = {
  directory: string;
  providerId: string;
  onSaved: () => void;
  onCancel: () => void;
  runtimeFetch?: (path: string, init: RuntimeFetchInit) => Promise<Response>;
  testID?: string;
};

type AddedRow = { row: string; id: string; name: string };

const NO_FIELDS: Fields = {};

let rowCounter = 0;
const nextRowKey = () => `row-${++rowCounter}`;

export function MachineProviderLabels(props: MachineProviderLabelsProps) {
  const draft = signal<MachineProviderLabelsDraft | null>(null);
  let initial: MachineProviderLabelsDraft | null = null;
  const added = signal<AddedRow[]>([]);
  const removed = signal<ReadonlySet<string>>(new Set());
  const headerName = signal("");
  const headerValue = signal("");
  const busy = signal(false);
  const failed = signal(false);
  const controller = new AbortController();
  cleanup(() => controller.abort());
  const fetcher = props.runtimeFetch ?? runtimeFetch;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  void fetcher(`/api/provider/${encodeURIComponent(props.providerId)}/labels/machine`, { directory: props.directory, signal: controller.signal, cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error(String(response.status));
      const value = machineProviderLabelsSchema.parse(await response.json());
      if (!controller.signal.aborted) {
        initial = value;
        draft.set(value);
      }
    })
    .catch(() => {
      if (!controller.signal.aborted) failed.set(true);
    });

  const enabledCount = () => (draft()?.models.filter((model) => model.enabled && !removed().has(model.id)).length ?? 0) + added().length;
  const complete = () => {
    const current = draft();
    if (!current || !current.name) return false;
    if (current.models.some((model) => !removed().has(model.id) && !model.name)) return false;
    if (added().some((row) => !row.id || !row.name)) return false;
    return Boolean(headerName()) === Boolean(headerValue()) || !current.supportsHeader;
  };
  const canSave = () => {
    const current = draft();
    return Boolean(current) && current?.writable !== false && !busy() && !(removed().size > 0 && enabledCount() === 0);
  };

  const save = async () => {
    const current = draft();
    const original = initial;
    if (!current || !original || busy() || controller.signal.aborted || !complete()) return;
    busy.set(true);
    failed.set(false);
    try {
      const originalNames = new Map(original.models.map(({ id, name }) => [id, name]));
      const gone = removed();
      const result = await fetcher(headerName() ? "/api/provider/edit-connection/machine" : "/api/provider/edit/machine", {
        directory: props.directory,
        signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerID: props.providerId,
          version: original.version,
          name: current.name === original.name ? undefined : current.name,
          models: current.models.filter(({ id, name }) => !gone.has(id) && name !== originalNames.get(id)).map(({ id, name }) => ({ id, name })),
          add: added().map(({ id, name }) => ({ id, name })),
          remove: [...gone],
          header: headerName() ? { name: headerName(), value: headerValue() } : undefined,
          metadata: current.metadata && Object.entries(current.metadata).flatMap(([id, row]) => {
            if (gone.has(id)) return [];
            const fields = changedModelFields(row, original.metadata?.[id]);
            return Object.keys(fields).length ? [{ id, fields }] : [];
          }),
          limits: current.limits && Object.entries(current.limits).flatMap(([id, value]) => {
            if (gone.has(id)) return [];
            const before = original.limits?.[id];
            if (value.context === before?.context && value.output === before?.output) return [];
            return [{
              id,
              context: value.context === before?.context ? undefined : value.context ?? null,
              output: value.output === before?.output ? undefined : value.output ?? null,
            }];
          }),
        }),
      });
      if (!result.ok) throw new Error(String(result.status));
      if (!controller.signal.aborted) props.onSaved();
    } catch {
      if (!controller.signal.aborted) failed.set(true);
    } finally {
      if (!controller.signal.aborted) busy.set(false);
    }
  };

  const setModelName = (id: string, name: string) => {
    const current = draft();
    if (current) draft.set({ ...current, models: current.models.map((row) => (row.id === id ? { ...row, name } : row)) });
  };
  const setLimit = (id: string, field: "context" | "output", text: string) => {
    const current = draft();
    if (!current) return;
    const saved = current.limits?.[id];
    const value = text.trim() === "" ? undefined : Number(text);
    draft.set({ ...current, limits: { ...current.limits, [id]: { ...saved, [field]: Number.isFinite(value) ? value : undefined } } });
  };
  const setMetadata = (id: string, value: Fields) => {
    const current = draft();
    if (current) draft.set({ ...current, metadata: { ...current.metadata, [id]: value } });
  };
  const toggleRemoved = (id: string) => {
    const next = new Set(removed());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    removed.set(next);
  };

  return (
    <SettingsSection testID={props.testID} title={t("settings.providers.page.custom.editTitle")}>
      <If when={draft()?.supportsEndpoint}>
        <MachineProviderEndpoint testID={part("endpoint")} directory={props.directory} providerId={props.providerId} version={draft()?.version ?? ""} onSaved={props.onSaved} />
      </If>
      <View class="gap-3">
        <If when={draft()}>
          <>
            <If when={draft()?.path}>
              <Text class="break-all text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.providers.page.configuredIn", { sources: draft()?.path ?? "" })}</Text>
            </If>
            <SettingsStackedField label={t("settings.providers.page.custom.field.name.label")}>
              <Input
                testID={part("name")}
                disabled={busy()}
                label={t("settings.providers.page.custom.field.name.label")}
                value={draft()?.name ?? ""}
                invalid={!draft()?.name}
                onChange={(name) => {
                  const current = draft();
                  if (current) draft.set({ ...current, name });
                }}
              />
            </SettingsStackedField>
            <If when={draft()?.supportsHeader}>
              <>
                <SettingsStackedField label={t("settings.providers.page.custom.headers.keyLabel")}>
                  <Input testID={part("header-name")} label={t("settings.providers.page.custom.headers.keyLabel")} value={headerName()} disabled={busy()} onChange={(value) => headerName.set(value)} />
                </SettingsStackedField>
                <SettingsStackedField label={t("settings.providers.page.custom.headers.valueLabel")}>
                  <Input testID={part("header-value")} masked label={t("settings.providers.page.custom.headers.valueLabel")} value={headerValue()} disabled={busy()} onChange={(value) => headerValue.set(value)} />
                </SettingsStackedField>
              </>
            </If>
            <Each of={draft()?.models ?? []} key={(model) => model.id}>{(model) => {
              const id = untracked(model).id;
              const locked = () => busy() || removed().has(id) || draft()?.writable === false;
              return (
              <SettingsStackedField label={id}>
                <Input testID={part(`model-${id}`)} class="shrink" disabled={busy() || removed().has(id)} label={id} value={model().name} onChange={(value) => setModelName(id, value)} />
                <If when={draft()?.limits}>
                  {(["context", "output"] as const).map((field) => {
                    const text = () => t(field === "context" ? "settings.providers.page.custom.models.contextWindow" : "settings.providers.page.custom.models.maxOutputTokens");
                    const saved = () => draft()?.limits?.[id]?.[field];
                    return (
                      <View class="w-[13.875rem] min-w-auto shrink gap-2">
                        <Text class={SETTINGS_FIELD_LABEL_CLASS}>{text()}</Text>
                        <View class="w-0 min-w-full">
                          <Input
                            testID={part(`model-${id}-${field}`)}
                            label={`${id}: ${text()}`}
                            disabled={locked()}
                            value={String(saved() ?? "")}
                            onChange={(value) => setLimit(id, field, value)}
                          />
                        </View>
                      </View>
                    );
                  })}
                </If>
                <If when={model().removable}>
                  <Button
                    testID={part(`model-${id}-remove`)}
                    size="xs"
                    variant="ghost"
                    disabled={busy() || (!removed().has(id) && enabledCount() <= 1)}
                    onPress={() => toggleRemoved(id)}
                    label={t(removed().has(id) ? "projectEditDialog.actions.undoRemove" : "settings.providers.page.custom.models.remove")}
                  />
                </If>
                <If when={draft()?.metadata?.[id]}>
                  <View class={cx("min-w-auto shrink", locked() && "pointer-events-none opacity-50")}>
                    <MachineModelFields testID={part(`model-${id}-fields`)} value={draft()?.metadata?.[id] ?? NO_FIELDS} onChange={(value: Fields) => setMetadata(id, value)} />
                  </View>
                </If>
              </SettingsStackedField>
              );
            }}</Each>
            <Each of={added()} key={(row) => row.row}>{(item) => {
              const row = untracked(item).row;
              return (
              <View class="gap-2">
                {(["id", "name"] as const).map((field) => {
                  const text = () => t(field === "id" ? "settings.providers.page.custom.models.idLabel" : "settings.providers.page.custom.models.nameLabel");
                  return (
                    <SettingsStackedField label={text()}>
                      <Input
                        testID={part(`added-${row}-${field}`)}
                        disabled={busy()}
                        label={text()}
                        value={item()[field]}
                        onChange={(value) => added.set(added().map((entry) => (entry.row === row ? { ...entry, [field]: value } : entry)))}
                      />
                    </SettingsStackedField>
                  );
                })}
                <Button
                  size="xs"
                  variant="ghost"
                  class="mt-0.5 self-start"
                  disabled={busy()}
                  onPress={() => added.set(added().filter((entry) => entry.row !== row))}
                  label={t("settings.providers.page.custom.models.remove")}
                />
              </View>
              );
            }}</Each>
            <Button
              testID={part("add-model")}
              class="mt-0.5 self-start"
              size="xs"
              variant="outline"
              disabled={busy()}
              onPress={() => added.set([...added(), { row: nextRowKey(), id: "", name: "" }])}
              label={t("settings.providers.page.custom.models.add")}
            />
          </>
        </If>
        <If when={failed()}>
          <Text testID={part("failed")} accessibilityLiveRegion="assertive" class="text-[16px] leading-[24px]">
            {t(draft() ? "settings.providers.page.toast.customProviderSaveFailed" : "settings.providers.page.toast.providerSourcesLoadFailed")}
          </Text>
        </If>
        <View class="flex-row gap-2">
          <Button testID={part("save")} disabled={!canSave()} size="xs" onPress={() => void save()} label={t("settings.providers.page.custom.actions.save")} />
          <Button testID={part("cancel")} disabled={busy()} variant="outline" size="xs" onPress={props.onCancel} label={t("settings.common.actions.cancel")} />
        </View>
      </View>
    </SettingsSection>
  );
}
